import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { can, type Permission, type Role } from '@roomsir-cc/shared';
import { env } from '../env';
import { one, q, type Db, pool } from '../db';
import { randomToken, sha256 } from './crypto';
import { forbidden, unauthorized, clientIp } from './http';

/** Host-only cookie on admin.roomsir.com; __Host- prefix in production forbids Domain and requires Secure. */
export const ADMIN_COOKIE = env.NODE_ENV === 'production' ? '__Host-rs_cc' : 'rs_cc';

export interface Admin {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  sessionId: string;
  mfaVerified: boolean;
  mfaEnabled: boolean;
}
declare module 'hono' {
  interface ContextVariableMap {
    admin: Admin | null;
  }
}

const cookieOpts = () => ({ httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'Strict' as const, path: '/' });

export async function createSession(c: Context, adminId: string, db: Db = pool) {
  const token = randomToken();
  const expires = new Date(Date.now() + env.SESSION_HOURS * 3600_000);
  const row = await one<{ id: string }>(
    `INSERT INTO cc_sessions(admin_id, token_hash, ip, user_agent, expires_at, idle_expires_at)
     VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' minutes')::interval) RETURNING id`,
    [adminId, sha256(token), clientIp(c), c.req.header('user-agent')?.slice(0, 300) ?? null, expires, String(env.SESSION_IDLE_MINUTES)],
    db,
  );
  setCookie(c, ADMIN_COOKIE, token, { ...cookieOpts(), expires });
  return row!.id;
}

export async function endSession(c: Context, reason = 'logout') {
  const token = getCookie(c, ADMIN_COOKIE);
  if (token) await q(`UPDATE cc_sessions SET revoked_at = now(), revoked_reason = $2 WHERE token_hash = $1 AND revoked_at IS NULL`, [sha256(token), reason]);
  deleteCookie(c, ADMIN_COOKIE, { path: '/' });
}

/** Loads the administrator for each request. Sliding idle timeout, absolute expiry, revocation. */
export const loadAdmin: MiddlewareHandler = async (c, next) => {
  c.set('admin', null);
  const token = getCookie(c, ADMIN_COOKIE);
  if (token) {
    const row = await one<any>(
      `UPDATE cc_sessions s SET last_seen_at = now(), idle_expires_at = now() + ($2 || ' minutes')::interval
         FROM cc_admins a
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND s.idle_expires_at > now()
          AND a.id = s.admin_id AND a.status = 'active'
        RETURNING s.id AS session_id, s.mfa_verified_at, a.id, a.email, a.full_name, a.role, a.mfa_enabled_at`,
      [sha256(token), String(env.SESSION_IDLE_MINUTES)],
    );
    if (row)
      c.set('admin', { id: row.id, email: row.email, fullName: row.full_name, role: row.role, sessionId: row.session_id, mfaVerified: !!row.mfa_verified_at, mfaEnabled: !!row.mfa_enabled_at });
  }
  await next();
};

/** Signed in AND past MFA. Everything except the sign-in / MFA enrolment flow requires this. */
export function requireAdmin(c: Context): Admin {
  const a = c.get('admin');
  if (!a) throw unauthorized();
  if (!a.mfaVerified) throw unauthorized(a.mfaEnabled ? 'Enter your authentication code.' : 'Set up two-factor authentication to continue.', a.mfaEnabled ? 'mfa_required' : 'mfa_setup_required');
  return a;
}

export function requirePerm(c: Context, ...perms: Permission[]): Admin {
  const a = requireAdmin(c);
  for (const p of perms) if (!can(a.role, p)) throw forbidden();
  return a;
}

/** Route middleware form of requirePerm. */
export const perm = (...perms: Permission[]): MiddlewareHandler => async (c, next) => {
  requirePerm(c, ...perms);
  await next();
};

export const hasPerm = (c: Context, p: Permission) => can(c.get('admin')?.role, p);
