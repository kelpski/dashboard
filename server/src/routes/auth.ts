import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { ROLE_PERMISSIONS, type Role } from '@roomsir-cc/shared';
import { env, stripeMode } from '../env';
import { one, q, tx } from '../db';
import { body, badRequest, unauthorized, ApiError, clientIp, notFound } from '../lib/http';
import { createSession, endSession, requireAdmin } from '../lib/auth';
import { decrypt, encrypt, hashPassword, newTotpSecret, randomToken, recoveryCodes, sha256, verifyPassword, totpStep } from '../lib/crypto';
import { rateLimit } from '../lib/ratelimit';
import { audit } from '../lib/audit';

export const auth = new Hono();

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
export const PASSWORD = z.string().min(12, 'Use at least 12 characters.').max(200);

async function loginEvent(c: Context, adminId: string | null, email: string | null, outcome: string) {
  await q('INSERT INTO cc_login_events(admin_id, email, outcome, ip, user_agent) VALUES ($1,$2,$3,$4,$5)', [adminId, email, outcome, clientIp(c), c.req.header('user-agent')?.slice(0, 300) ?? null]);
}

function publicAdmin(a: { id: string; email: string; fullName: string; role: Role; mfaEnabled: boolean; mfaVerified: boolean }) {
  return { ...a, permissions: ROLE_PERMISSIONS[a.role] };
}

/** Session state for the UI. Returns a signed-out shape instead of 401 so the app can route. */
auth.get('/session', (c) => {
  const a = c.get('admin');
  return c.json({
    admin: a ? publicAdmin(a) : null,
    environment: env.CC_ENVIRONMENT,
    stripeMode,
    sessionIdleMinutes: env.SESSION_IDLE_MINUTES,
  });
});

auth.post('/login', rateLimit('login', 10, 15 * 60_000), async (c) => {
  const { email, password } = await body(c, z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }));
  const a = await one<any>('SELECT * FROM cc_admins WHERE email = $1', [email]);
  const generic = () => unauthorized('Email or password is incorrect.', 'bad_credentials');
  if (a?.locked_until && new Date(a.locked_until) > new Date()) {
    await loginEvent(c, a.id, email, 'locked');
    throw new ApiError(423, 'locked', `Too many failed attempts. Try again after ${new Date(a.locked_until).toISOString().slice(11, 16)} UTC or ask an owner to reset your access.`);
  }
  const ok = await verifyPassword(password, a?.password_hash ?? null);
  if (!a || !ok) {
    if (a) {
      const fails = a.failed_logins + 1;
      await q(`UPDATE cc_admins SET failed_logins = $2::int, locked_until = CASE WHEN $2::int >= $3::int THEN now() + ($4 || ' minutes')::interval END WHERE id = $1`, [a.id, fails, MAX_FAILS, String(LOCK_MINUTES)]);
    }
    await loginEvent(c, a?.id ?? null, email, 'bad_password');
    throw generic();
  }
  if (a.status !== 'active') {
    await loginEvent(c, a.id, email, a.status);
    throw generic();
  }
  await q('UPDATE cc_admins SET failed_logins = 0, locked_until = NULL WHERE id = $1', [a.id]);
  await createSession(c, a.id);
  await loginEvent(c, a.id, email, 'password_ok');
  return c.json({ next: a.mfa_enabled_at ? 'mfa' : 'mfa_setup' });
});

/** Step 2: TOTP or a one-time recovery code. */
auth.post('/mfa/verify', rateLimit('mfa', 10, 15 * 60_000), async (c) => {
  const s = c.get('admin');
  if (!s) throw unauthorized();
  if (!s.mfaEnabled) throw badRequest('mfa_not_enabled', 'Set up two-factor authentication first.');
  const { code } = await body(c, z.object({ code: z.string().trim().min(6).max(20) }));
  const a = await one<any>('SELECT mfa_secret_enc, mfa_recovery_hashes, failed_logins FROM cc_admins WHERE id = $1', [s.id]);
  const step = /^\d{6}$/.test(code) ? totpStep(decrypt(a.mfa_secret_enc), code) : null;
  // a code is single-use: refuse any step at or before the last accepted one
  // (atomic, so two concurrent requests can't both use the same code)
  let ok = step !== null && !!(await one('UPDATE cc_admins SET mfa_last_step = $2 WHERE id = $1 AND (mfa_last_step IS NULL OR mfa_last_step < $2) RETURNING id', [s.id, step]));
  let usedRecovery = false;
  if (!ok && a.mfa_recovery_hashes.includes(sha256(code.toLowerCase()))) {
    ok = true;
    usedRecovery = true;
    await q('UPDATE cc_admins SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, $2) WHERE id = $1', [s.id, sha256(code.toLowerCase())]);
  }
  if (!ok) {
    await q(`UPDATE cc_admins SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + ($3 || ' minutes')::interval END WHERE id = $1`, [s.id, MAX_FAILS, String(LOCK_MINUTES)]);
    await loginEvent(c, s.id, s.email, 'mfa_failed');
    if (a.failed_logins + 1 >= MAX_FAILS) await endSession(c, 'mfa_lockout');
    throw unauthorized('That code is not valid.', 'bad_code');
  }
  await q('UPDATE cc_sessions SET mfa_verified_at = now() WHERE id = $1', [s.sessionId]);
  await q('UPDATE cc_admins SET last_login_at = now(), failed_logins = 0 WHERE id = $1', [s.id]);
  await loginEvent(c, s.id, s.email, usedRecovery ? 'mfa_recovery_code' : 'success');
  return c.json({ ok: true, usedRecovery });
});

/** Enrolment: issue a secret (stored encrypted, inactive until confirmed). */
auth.post('/mfa/setup', async (c) => {
  const s = c.get('admin');
  if (!s) throw unauthorized();
  if (s.mfaEnabled && !s.mfaVerified) throw unauthorized('Verify your current code first.', 'mfa_required');
  if (s.mfaEnabled) throw badRequest('mfa_enabled', 'Two-factor authentication is already active. Reset it from Security to enrol a new device.');
  const secret = newTotpSecret();
  await q('UPDATE cc_admins SET mfa_secret_enc = $2 WHERE id = $1 AND mfa_enabled_at IS NULL', [s.id, encrypt(secret)]);
  const label = encodeURIComponent(`Roomsir Control Center:${s.email}`);
  return c.json({ secret, otpauth: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Roomsir Control Center')}&algorithm=SHA1&digits=6&period=30` });
});

auth.post('/mfa/enable', rateLimit('mfa', 10, 15 * 60_000), async (c) => {
  const s = c.get('admin');
  if (!s) throw unauthorized();
  if (s.mfaEnabled) throw badRequest('mfa_enabled', 'Already enabled.');
  const { code } = await body(c, z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }));
  const a = await one<any>('SELECT mfa_secret_enc FROM cc_admins WHERE id = $1', [s.id]);
  const step = a?.mfa_secret_enc ? totpStep(decrypt(a.mfa_secret_enc), code) : null;
  if (step === null) throw unauthorized('That code is not valid. Check the time on your phone and try again.', 'bad_code');
  const codes = recoveryCodes();
  await tx(async (db) => {
    await q('UPDATE cc_admins SET mfa_enabled_at = now(), mfa_recovery_hashes = $2, mfa_last_step = $3, last_login_at = now() WHERE id = $1', [s.id, codes.map((x) => sha256(x)), step], db);
    await q('UPDATE cc_sessions SET mfa_verified_at = now() WHERE id = $1', [s.sessionId], db);
    await audit(c, 'security.mfa_enabled', 'admin', s.id, { db });
  });
  await loginEvent(c, s.id, s.email, 'mfa_enrolled');
  return c.json({ recoveryCodes: codes });
});

auth.post('/logout', async (c) => {
  const s = c.get('admin');
  await endSession(c);
  if (s) await loginEvent(c, s.id, s.email, 'logout');
  return c.json({ ok: true });
});

/** Accept an invitation or a reset link: set the password. MFA enrolment follows at first sign-in. */
auth.post('/token/accept', rateLimit('token', 10, 15 * 60_000), async (c) => {
  const input = await body(c, z.object({ token: z.string().min(20).max(200), password: PASSWORD, fullName: z.string().trim().min(2).max(120).optional() }));
  const done = await tx(async (db) => {
    const t = await one<any>(`UPDATE cc_admin_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING *`, [sha256(input.token)], db);
    if (!t) throw badRequest('invalid_token', 'This link is invalid or has expired. Ask an owner for a new one.');
    const a = await one<any>(
      `UPDATE cc_admins SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL,
          status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
          full_name = coalesce($3, full_name),
          -- a password reset also resets MFA enrolment
          mfa_enabled_at = CASE WHEN $4 = 'reset_password' THEN NULL ELSE mfa_enabled_at END,
          mfa_secret_enc = CASE WHEN $4 = 'reset_password' THEN NULL ELSE mfa_secret_enc END,
          mfa_recovery_hashes = CASE WHEN $4 = 'reset_password' THEN '{}' ELSE mfa_recovery_hashes END,
          mfa_last_step = CASE WHEN $4 = 'reset_password' THEN NULL ELSE mfa_last_step END
        WHERE id = $1 RETURNING id, email, status`,
      [t.admin_id, await hashPassword(input.password), input.fullName ?? null, t.kind],
      db,
    );
    if (!a || a.status === 'suspended') throw badRequest('invalid_token', 'This account is not active.');
    await q(`UPDATE cc_sessions SET revoked_at = now(), revoked_reason = 'password_set' WHERE admin_id = $1 AND revoked_at IS NULL`, [a.id], db);
    await audit(c, t.kind === 'invite' ? 'team.invite_accepted' : 'security.password_reset', 'admin', a.id, { db, adminId: a.id });
    return a;
  });
  return c.json({ ok: true, email: done.email });
});

auth.get('/token/:token', async (c) => {
  const t = await one<any>(`SELECT t.kind, a.email, a.full_name FROM cc_admin_tokens t JOIN cc_admins a ON a.id = t.admin_id WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now()`, [sha256(c.req.param('token'))]);
  if (!t) throw notFound('Link');
  return c.json({ kind: t.kind, email: t.email, fullName: t.full_name });
});

// ── own security ──
auth.post('/password', async (c) => {
  const a = requireAdmin(c);
  const i = await body(c, z.object({ current: z.string().min(1), next: PASSWORD }));
  const row = await one<any>('SELECT password_hash FROM cc_admins WHERE id = $1', [a.id]);
  if (!(await verifyPassword(i.current, row.password_hash))) throw badRequest('bad_password', 'Your current password is incorrect.');
  await q('UPDATE cc_admins SET password_hash = $2, password_changed_at = now() WHERE id = $1', [a.id, await hashPassword(i.next)]);
  await q(`UPDATE cc_sessions SET revoked_at = now(), revoked_reason = 'password_changed' WHERE admin_id = $1 AND id <> $2 AND revoked_at IS NULL`, [a.id, a.sessionId]);
  await audit(c, 'security.password_changed', 'admin', a.id);
  return c.json({ ok: true });
});

auth.get('/security', async (c) => {
  const a = requireAdmin(c);
  const sessions = await q(`SELECT id, ip, user_agent, created_at, last_seen_at, expires_at, (id = $2) AS current FROM cc_sessions WHERE admin_id = $1 AND revoked_at IS NULL AND expires_at > now() AND idle_expires_at > now() ORDER BY last_seen_at DESC`, [a.id, a.sessionId]);
  const logins = await q(`SELECT outcome, ip, user_agent, created_at FROM cc_login_events WHERE admin_id = $1 ORDER BY created_at DESC LIMIT 50`, [a.id]);
  const me = await one<any>('SELECT mfa_enabled_at, cardinality(mfa_recovery_hashes) AS recovery_left, password_changed_at, last_login_at FROM cc_admins WHERE id = $1', [a.id]);
  return c.json({ sessions, logins, mfaEnabledAt: me.mfa_enabled_at, recoveryCodesLeft: me.recovery_left, passwordChangedAt: me.password_changed_at });
});

auth.post('/sessions/:id/revoke', async (c) => {
  const a = requireAdmin(c);
  await q(`UPDATE cc_sessions SET revoked_at = now(), revoked_reason = 'revoked_by_self' WHERE id = $1 AND admin_id = $2 AND revoked_at IS NULL`, [c.req.param('id'), a.id]);
  await audit(c, 'security.session_revoked', 'session', c.req.param('id'));
  return c.json({ ok: true });
});

// ── preferences (sidebar, theme, dashboard layout) ──
auth.get('/preferences', async (c) => {
  const a = requireAdmin(c);
  const r = await one<any>('SELECT data FROM cc_preferences WHERE admin_id = $1', [a.id]);
  return c.json({ preferences: r?.data ?? {} });
});
auth.put('/preferences', async (c) => {
  const a = requireAdmin(c);
  const data = await body(c, z.record(z.unknown()).refine((v) => JSON.stringify(v).length < 20_000, 'Preferences too large'));
  await q(`INSERT INTO cc_preferences(admin_id, data) VALUES ($1,$2) ON CONFLICT (admin_id) DO UPDATE SET data = cc_preferences.data || $2, updated_at = now()`, [a.id, JSON.stringify(data)]);
  return c.json({ ok: true });
});

export function newAdminToken() {
  const token = randomToken(32);
  return { token, hash: sha256(token) };
}
