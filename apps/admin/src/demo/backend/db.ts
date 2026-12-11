/**
 * Demo replacement for server/src/db.ts: PostgreSQL running in the browser (PGlite), persisted
 * in IndexedDB. The fetch shim serialises API requests, so BEGIN/COMMIT on the single
 * connection is enough for transactions.
 */
import { PGlite, types } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';

let pg: PGlite;
const DATA_DIR = 'idb://roomsir-cc-demo';
const IDB_NAME = '/pglite/roomsir-cc-demo';

/** Loads a pg_dump (plain format): SQL runs as-is, COPY ... FROM stdin blocks go through /dev/blob. */
async function loadDump(pg: PGlite, text: string) {
  const lines = text.split('\n');
  let sql: string[] = [];
  const flush = async () => {
    if (sql.length) await pg.exec(sql.join('\n'));
    sql = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('COPY ') && line.endsWith('FROM stdin;')) {
      await flush();
      const end = lines.indexOf('\\.', i + 1);
      const rows = lines.slice(i + 1, end);
      i = end;
      if (!rows.length) continue;
      const data = rows.join('\n') + '\n';
      const t = performance.now();
      await pg.query(line.replace('FROM stdin;', "FROM '/dev/blob'"), [], { blob: new Blob([data]) });
      if (import.meta.env.DEV || location.search.includes('demo-debug')) console.info(`[demo] ${line.split(' ')[1]} ${Math.round(performance.now() - t)} ms`);
    } else if (!line.startsWith('\\')) sql.push(line); // psql meta-commands (\restrict) are not SQL
  }
  await flush();
}

/**
 * Moves every date and timestamp forward by whole days so the snapshot always ends "today".
 * Tables with a unique key on a date column are moved in two steps to avoid transient clashes.
 */
const SHIFT = `
DO $$
DECLARE t record; days int := $DAYS$; sets text; sets_far text; sets_back text;
BEGIN
  IF days = 0 THEN RETURN; END IF;
  FOR t IN
    SELECT c.table_name,
           string_agg(format('%I = %I + %s', c.column_name, c.column_name, CASE WHEN c.data_type = 'date' THEN days::text ELSE format('interval ''%s days''', days) END), ', ') sets,
           string_agg(format('%I = %I + %s', c.column_name, c.column_name, CASE WHEN c.data_type = 'date' THEN '100000' ELSE 'interval ''100000 days''' END), ', ') sets_far,
           string_agg(format('%I = %I - %s', c.column_name, c.column_name, CASE WHEN c.data_type = 'date' THEN (100000 - days)::text ELSE format('interval ''%s days''', 100000 - days) END), ', ') sets_back,
           bool_or(EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
                            WHERE i.indrelid = format('public.%I', c.table_name)::regclass AND i.indisunique AND a.attname = c.column_name)) uniq
      FROM information_schema.columns c JOIN information_schema.tables tb ON tb.table_name = c.table_name AND tb.table_schema = 'public' AND tb.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public' AND c.data_type IN ('date', 'timestamp with time zone', 'timestamp without time zone') AND c.table_name <> 'demo_meta'
     GROUP BY c.table_name
  LOOP
    IF t.uniq THEN
      EXECUTE format('UPDATE %I SET %s', t.table_name, t.sets_far);
      EXECUTE format('UPDATE %I SET %s', t.table_name, t.sets_back);
    ELSE
      EXECUTE format('UPDATE %I SET %s', t.table_name, t.sets);
    END IF;
  END LOOP;
END $$;`;

// Durable (not relaxed): every write reaches IndexedDB before the query returns.
const options = () => ({
  extensions: { citext },
  parsers: { [types.DATE]: (v: string) => v, [types.INT8]: (v: string) => Number(v), [types.NUMERIC]: (v: string) => (v == null ? null : Number(v)) },
});

const deleteIdb = () =>
  new Promise<void>((resolve, reject) => {
    const r = indexedDB.deleteDatabase(IDB_NAME);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
    r.onblocked = () => resolve();
  });

/**
 * Builds the visitor's copy in memory (load the snapshot, move dates to today, compact), then
 * stores the finished database in IndexedDB in one step. Doing the heavy writes in memory keeps
 * the stored copy small and means a half-finished load can never be left behind.
 */
async function build(version: string, snapshot: () => Promise<string>, t0: string): Promise<Blob> {
  const t = performance.now();
  const mem = await PGlite.create(options());
  await loadDump(mem, await snapshot());
  await mem.exec('SET search_path = public');
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(t0)) / 86_400_000));
  await mem.exec(`SET session_replication_role = replica;\n${SHIFT.replace('$DAYS$', String(days))}\nSET session_replication_role = DEFAULT;`);
  await mem.exec(`CREATE TABLE demo_meta(version text); INSERT INTO demo_meta VALUES ('${version.replace(/'/g, '')}');`);
  await mem.exec('VACUUM FULL');
  await mem.exec('CHECKPOINT');
  const tar = await mem.dumpDataDir('none');
  await mem.close();
  console.info(`[demo] sample data prepared in ${Math.round(performance.now() - t)} ms (dates moved forward ${days} day(s))`);
  return tar;
}

export async function initDemoDb(version: string, snapshot: () => Promise<string>, t0: string) {
  const exists = (await indexedDB.databases?.())?.some((d) => d.name === IDB_NAME) ?? true;
  if (exists) {
    pg = await PGlite.create(DATA_DIR, options());
    const ok = await pg
      .query<{ version: string }>('SELECT version FROM demo_meta')
      .then((r) => r.rows[0]?.version === version)
      .catch((e) => (console.warn('[demo] stored copy unreadable, rebuilding:', e), false));
    if (ok) return void (await pg.exec('SET search_path = public'));
    await pg.close();
  }
  const tar = await build(version, snapshot, t0);
  await deleteIdb();
  pg = await PGlite.create(DATA_DIR, { ...options(), loadDataDir: tar });
  await pg.exec('SET search_path = public');
}

/** Wipes everything; the next page load re-creates the demo data. */
export async function resetDemoDb() {
  await pg.close();
  await deleteIdb();
}

const run = (sql: string, params?: unknown[]) => pg.query(sql, (params ?? []) as any[]);

const client = { query: run, release() {} };
export const pool = { query: run, connect: async () => client, end: async () => {} };
export type Db = typeof pool | typeof client;

export async function q<T = any>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}
export async function one<T = any>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T | null> {
  return (await q<T>(sql, params, db))[0] ?? null;
}
export async function tx<T>(fn: (c: typeof client) => Promise<T>): Promise<T> {
  await run('BEGIN');
  try {
    const out = await fn(client);
    await run('COMMIT');
    return out;
  } catch (e) {
    await run('ROLLBACK').catch(() => {});
    throw e;
  }
}
