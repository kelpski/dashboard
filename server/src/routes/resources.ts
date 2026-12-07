import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { one, q } from '../db';
import { forbidden, notFound, badRequest, toCsv, body } from '../lib/http';
import { hasPerm, requireAdmin, requirePerm } from '../lib/auth';
import { audit } from '../lib/audit';
import { RESOURCES, RESOURCE_MAP, SECRET_COLUMNS, PII_COLUMNS, type Resource, type Column } from '../services/resources';

export const resources = new Hono();

export function maskEmail(v: string) {
  const [u, d] = v.split('@');
  return d ? `${u.slice(0, 1)}•••@${d}` : '•••';
}
export function mask(v: unknown, kind: Column['pii']): unknown {
  if (v == null || v === '') return v;
  if (kind === 'email') return maskEmail(String(v));
  if (kind === 'phone') return String(v).slice(0, 4) + ' ••• ••' + String(v).slice(-2);
  const s = String(v);
  return s.split(/\s+/).map((w) => w.slice(0, 1) + '•••').join(' ');
}

function meta(r: Resource) {
  return {
    key: r.key, label: r.label, group: r.group, description: r.description, link: r.link ?? null,
    defaultSort: r.defaultSort, defaultDir: r.defaultDir ?? 'desc', hasDate: !!r.dateColumn, rawTable: r.table ?? null,
    columns: r.columns.map((col) => ({ key: col.key, label: col.label, type: col.type, sortable: col.sortable !== false, hidden: !!col.hidden, filter: col.filter ?? null, pii: !!col.pii })),
  };
}

function access(c: Context, key: string): Resource {
  const r = RESOURCE_MAP.get(key);
  if (!r) throw notFound('Table');
  requirePerm(c, r.perm);
  return r;
}

const listQuery = z.object({
  search: z.string().max(120).optional(),
  sort: z.string().max(60).optional(),
  dir: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Builds a parameterised query using only declared columns. */
export function buildQuery(r: Resource, input: Record<string, string | undefined>, opts: { limit?: number; offset?: number } = {}) {
  const p = listQuery.parse(input);
  const params: unknown[] = [];
  const where: string[] = [];
  if (r.where) where.push(`(${r.where})`);
  if (p.search && r.search?.length) {
    params.push(`%${p.search.replace(/[%_\\]/g, (m) => '\\' + m)}%`);
    where.push(`(${r.search.map((s) => `${s} ILIKE $${params.length}`).join(' OR ')})`);
  }
  for (const col of r.columns) {
    const v = input[`f.${col.key}`];
    if (v == null || v === '' || !col.filter) continue;
    if (col.filter === 'bool') {
      if (v !== 'true' && v !== 'false') throw badRequest('bad_filter', `Invalid filter for ${col.label}`);
      where.push(`coalesce((${col.sql})::boolean, false) = ${v === 'true'}`);
    } else {
      const vals = v.split(',').filter((x) => (col.filter as readonly string[]).includes(x));
      if (!vals.length) throw badRequest('bad_filter', `Invalid filter for ${col.label}`);
      params.push(vals);
      // multi-status columns (e.g. "confirmed, delivered") match any listed value
      where.push(`string_to_array(replace((${col.sql})::text, ' ', ''), ',') && $${params.length}::text[]`);
    }
  }
  if (r.dateColumn && p.from) { params.push(p.from); where.push(`${r.dateColumn} >= $${params.length}::date`); }
  if (r.dateColumn && p.to) { params.push(p.to); where.push(`${r.dateColumn} < ($${params.length}::date + 1)`); }
  const sortCol = r.columns.find((x) => x.key === (p.sort ?? r.defaultSort) && x.sortable !== false) ?? r.columns.find((x) => x.key === r.defaultSort)!;
  const dir = (p.dir ?? r.defaultDir ?? 'desc') === 'asc' ? 'ASC' : 'DESC';
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const select = r.columns.map((col) => `${col.sql} AS "${col.key}"`).join(', ');
  const limit = opts.limit ?? p.pageSize;
  const offset = opts.offset ?? (p.page - 1) * p.pageSize;
  return {
    sql: `SELECT ${select} FROM ${r.from} ${w} ORDER BY ${sortCol.sql} ${dir} NULLS LAST LIMIT ${limit} OFFSET ${offset}`,
    countSql: `SELECT count(*)::int n FROM ${r.from} ${w}`,
    params,
    page: p.page,
    pageSize: p.pageSize,
  };
}

function redactRows(c: Context, r: Resource, rows: any[]) {
  if (hasPerm(c, 'customers.pii')) return rows;
  const pii = r.columns.filter((x) => x.pii);
  return rows.map((row) => {
    for (const col of pii) row[col.key] = mask(row[col.key], col.pii);
    return row;
  });
}

resources.get('/', (c) => {
  requireAdmin(c);
  return c.json({ resources: RESOURCES.filter((r) => hasPerm(c, r.perm)).map(meta) });
});

resources.get('/:key', async (c) => {
  const r = access(c, c.req.param('key'));
  const qy = buildQuery(r, c.req.query());
  const [rows, count] = await Promise.all([q(qy.sql, qy.params), one<{ n: number }>(qy.countSql, qy.params)]);
  return c.json({ resource: meta(r), rows: redactRows(c, r, rows), total: count?.n ?? 0, page: qy.page, pageSize: qy.pageSize, piiMasked: !hasPerm(c, 'customers.pii') });
});

/** CSV export of the current filtered view (max 50k rows). Audited. */
resources.get('/:key/export', async (c) => {
  const r = access(c, c.req.param('key'));
  const admin = requirePerm(c, 'reports.export');
  const containsPii = r.columns.some((x) => x.pii);
  if (r.group === 'Infrastructure' || r.group === 'Compliance') requirePerm(c, 'database.export');
  const qy = buildQuery(r, c.req.query(), { limit: 50_000, offset: 0 });
  const rows = redactRows(c, r, await q(qy.sql, qy.params));
  await audit(c, 'data.exported', 'resource', r.key, { after: { rows: rows.length, filters: c.req.query(), piiIncluded: containsPii && hasPerm(c, 'customers.pii') } });
  const csv = toCsv(rows, r.columns.map((x) => ({ key: x.key, label: x.label })));
  void admin;
  return new Response('﻿' + csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="roomsir-${r.key}-${new Date().toISOString().slice(0, 10)}.csv"`, 'cache-control': 'no-store' },
  });
});

/** Raw record view for the database explorer (secret columns removed, PII masked without permission). */
resources.get('/:key/record/:id', async (c) => {
  const r = access(c, c.req.param('key'));
  if (!r.table) throw notFound('Record view');
  const pk = r.table === 'legal_documents' ? 'slug' : 'id';
  const row = await one<any>(`SELECT * FROM ${r.table} WHERE ${pk}::text = $1`, [c.req.param('id')]);
  if (!row) throw notFound('Record');
  const pii = hasPerm(c, 'customers.pii');
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (SECRET_COLUMNS.test(k)) continue;
    out[k] = !pii && PII_COLUMNS.test(k) ? (k.includes('email') ? mask(v, 'email') : v == null ? v : '•••') : v;
  }
  if (pii && r.columns.some((x) => x.pii)) await audit(c, 'data.viewed_sensitive', r.table, c.req.param('id'));
  const [notes, history] = await Promise.all([
    q(`SELECT n.id, n.body, n.created_at, a.full_name AS author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity=$1 AND n.entity_id=$2 ORDER BY n.created_at DESC`, [r.table, c.req.param('id')]),
    hasPerm(c, 'audit.view') ? q(`SELECT created_at, admin_email, action, reason, before, after FROM cc_audit_log WHERE entity=$1 AND entity_id=$2 ORDER BY created_at DESC LIMIT 50`, [r.table, c.req.param('id')]) : Promise.resolve([]),
  ]);
  // Foreign keys: lets the explorer link to related records.
  const fks = await q(
    `SELECT kcu.column_name AS column, ccu.table_name AS references FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_name = $1 AND tc.table_schema = 'public'`,
    [r.table],
  );
  const tableToResource = Object.fromEntries(RESOURCES.filter((x) => x.table && hasPerm(c, x.perm)).map((x) => [x.table, x.key]));
  return c.json({
    record: out,
    notes,
    history,
    relations: fks.map((f: any) => ({ column: f.column, table: f.references, resource: tableToResource[f.references] ?? null })),
  });
});

// ── internal notes on any record ──
resources.post('/notes', async (c) => {
  const a = requireAdmin(c);
  const i = await body(c, z.object({ entity: z.string().regex(/^[a-z_]+$/).max(40), entityId: z.string().max(80), body: z.string().trim().min(1).max(5000) }));
  const allowed = new Set(RESOURCES.filter((x) => x.table && hasPerm(c, x.perm)).map((x) => x.table!));
  if (!allowed.has(i.entity)) throw forbidden();
  const n = await one(`INSERT INTO cc_notes(entity, entity_id, admin_id, body) VALUES ($1,$2,$3,$4) RETURNING id, created_at`, [i.entity, i.entityId, a.id, i.body]);
  await audit(c, 'note.added', i.entity, i.entityId);
  return c.json({ note: n });
});
