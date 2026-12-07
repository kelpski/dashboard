import type { Context } from 'hono';
import { q, type Db, pool } from '../db';
import { clientIp } from './http';

/** Masks values that must never be stored in the audit log. */
function scrub(v: unknown): unknown {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(scrub);
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) out[k] = /password|secret|token|hash|card|cvc|iban/i.test(k) ? '[redacted]' : scrub(val);
  return out;
}

export async function audit(
  c: Context | null,
  action: string,
  entity: string,
  entityId: string | null,
  opts: { before?: unknown; after?: unknown; reason?: string | null; db?: Db; adminId?: string | null } = {},
) {
  const a = c?.get('admin');
  await q(
    `INSERT INTO cc_audit_log(admin_id, admin_email, admin_role, action, entity, entity_id, before, after, reason, ip, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      opts.adminId ?? a?.id ?? null,
      a?.email ?? null,
      a?.role ?? null,
      action,
      entity,
      entityId,
      opts.before === undefined ? null : JSON.stringify(scrub(opts.before)),
      opts.after === undefined ? null : JSON.stringify(scrub(opts.after)),
      opts.reason ?? null,
      c ? clientIp(c) : null,
      c?.req.header('user-agent')?.slice(0, 300) ?? null,
    ],
    opts.db ?? pool,
  );
}
