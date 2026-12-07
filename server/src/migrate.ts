import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { pool } from './db';

const dir = fileURLToPath(new URL('../migrations', import.meta.url));

/**
 * Applies Control Center migrations. Requires the marketplace core schema to
 * exist already (users, orders, ...): the marketplace API owns and migrates it.
 */
export async function migrate(log = true) {
  const core = await pool.query(`SELECT to_regclass('public.orders') IS NOT NULL AS ok, to_regclass('public.users') IS NOT NULL AS users`);
  if (!core.rows[0].ok || !core.rows[0].users)
    throw new Error('The Roomsir core schema is missing. Point DATABASE_URL at the marketplace database and run its migrations first (kelpski/roomsir-app: pnpm db:migrate).');
  await pool.query('CREATE TABLE IF NOT EXISTS cc_schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM cc_schema_migrations')).rows.map((r) => r.name));
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(readFileSync(join(dir, f), 'utf8'));
      await c.query('INSERT INTO cc_schema_migrations(name) VALUES ($1)', [f]);
      await c.query('COMMIT');
      if (log) console.log(`applied ${f}`);
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
}

export async function migrationStatus() {
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = await pool.query('SELECT name, applied_at FROM cc_schema_migrations ORDER BY name').catch(() => ({ rows: [] as any[] }));
  const core = await pool.query('SELECT name, applied_at FROM schema_migrations ORDER BY name').catch(() => ({ rows: [] as any[] }));
  return {
    controlCenter: files.map((f) => ({ name: f, appliedAt: applied.rows.find((r: any) => r.name === f)?.applied_at ?? null })),
    marketplace: core.rows.map((r: any) => ({ name: r.name, appliedAt: r.applied_at })),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrate().then(() => pool.end()).catch((e) => { console.error(e.message ?? e); process.exit(1); });
}
