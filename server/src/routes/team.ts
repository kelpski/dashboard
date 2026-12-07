import { Hono } from 'hono';
import { z } from 'zod';
import { ROLES, ROLE_LABELS, ROLE_PERMISSIONS, PERMISSIONS, canManageRole, type Role } from '@roomsir-cc/shared';
import { env } from '../env';
import { one, q, tx } from '../db';
import { body, forbidden, notFound, badRequest, conflict } from '../lib/http';
import { perm, requirePerm } from '../lib/auth';
import { audit } from '../lib/audit';
import { newAdminToken } from './auth';

export const team = new Hono();

team.get('/', perm('team.view'), async (c) => {
  const rows = await q(`SELECT a.id, a.email, a.full_name, a.role, a.status, a.mfa_enabled_at IS NOT NULL mfa, a.last_login_at, a.created_at, a.locked_until,
      (SELECT count(*)::int FROM cc_sessions s WHERE s.admin_id=a.id AND s.revoked_at IS NULL AND s.expires_at > now() AND s.idle_expires_at > now()) sessions,
      b.full_name invited_by FROM cc_admins a LEFT JOIN cc_admins b ON b.id=a.created_by ORDER BY a.status, a.role, a.full_name`);
  return c.json({ members: rows });
});

team.get('/roles', perm('team.view'), (c) =>
  c.json({ roles: ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r], permissions: ROLE_PERMISSIONS[r] })), permissions: Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label })) }),
);

team.get('/logins', perm('team.view'), async (c) => {
  return c.json({ logins: await q(`SELECT l.created_at, l.email, l.outcome, l.ip, l.user_agent, a.full_name FROM cc_login_events l LEFT JOIN cc_admins a ON a.id=l.admin_id ORDER BY l.created_at DESC LIMIT 200`) });
});

/** No public registration: members are invited with a single-use link (72 h). */
team.post('/invite', async (c) => {
  const actor = requirePerm(c, 'team.manage');
  const i = await body(c, z.object({ email: z.string().trim().email().max(200), fullName: z.string().trim().min(2).max(120), role: z.enum(ROLES) }));
  if (!canManageRole(actor.role, i.role)) throw forbidden('You cannot grant that role.');
  const { token, hash } = newAdminToken();
  const a = await tx(async (db) => {
    const exists = await one('SELECT 1 FROM cc_admins WHERE email=$1', [i.email], db);
    if (exists) throw conflict('exists', 'This person is already on the team.');
    const a = await one<any>(`INSERT INTO cc_admins(email, full_name, role, status, created_by) VALUES ($1,$2,$3,'invited',$4) RETURNING id, email, role`, [i.email, i.fullName, i.role, actor.id], db);
    await q(`INSERT INTO cc_admin_tokens(admin_id, kind, token_hash, expires_at, created_by) VALUES ($1,'invite',$2, now() + interval '72 hours', $3)`, [a.id, hash, actor.id], db);
    await audit(c, 'team.invited', 'admin', a.id, { after: { email: i.email, role: i.role }, db });
    return a;
  });
  // The link is shown once to the inviter to pass on through a trusted channel.
  return c.json({ member: a, inviteUrl: `${env.ADMIN_URL}/accept?token=${token}`, expiresInHours: 72 });
});

async function target(id: string) {
  const t = await one<any>('SELECT id, email, role, status FROM cc_admins WHERE id=$1', [id]);
  if (!t) throw notFound('Team member');
  return t;
}

team.post('/:id/role', async (c) => {
  const actor = requirePerm(c, 'team.manage');
  const { role, reason } = await body(c, z.object({ role: z.enum(ROLES), reason: z.string().trim().min(3).max(300) }));
  const t = await target(c.req.param('id'));
  if (t.id === actor.id) throw forbidden('You cannot change your own role.');
  if (!canManageRole(actor.role, t.role as Role) || !canManageRole(actor.role, role)) throw forbidden('You cannot manage that role.');
  if (t.role === 'owner' && role !== 'owner') {
    const owners = await one<any>(`SELECT count(*)::int n FROM cc_admins WHERE role='owner' AND status='active'`);
    if (owners.n <= 1) throw badRequest('last_owner', 'There must always be at least one active owner.');
  }
  await tx(async (db) => {
    await q('UPDATE cc_admins SET role=$2 WHERE id=$1', [t.id, role], db);
    // force re-authentication so the new permissions apply everywhere
    await q(`UPDATE cc_sessions SET revoked_at=now(), revoked_reason='role_changed' WHERE admin_id=$1 AND revoked_at IS NULL`, [t.id], db);
    await audit(c, 'team.role_changed', 'admin', t.id, { before: { role: t.role }, after: { role }, reason, db });
  });
  return c.json({ ok: true });
});

team.post('/:id/status', async (c) => {
  const actor = requirePerm(c, 'team.manage');
  const { status, reason } = await body(c, z.object({ status: z.enum(['active', 'suspended']), reason: z.string().trim().min(3).max(300) }));
  const t = await target(c.req.param('id'));
  if (t.id === actor.id) throw forbidden('You cannot suspend yourself.');
  if (!canManageRole(actor.role, t.role)) throw forbidden('You cannot manage that member.');
  if (t.status === 'invited' && status === 'active') throw badRequest('invited', 'Invited members activate themselves by accepting the invitation.');
  if (t.role === 'owner' && status === 'suspended') {
    const owners = await one<any>(`SELECT count(*)::int n FROM cc_admins WHERE role='owner' AND status='active'`);
    if (owners.n <= 1) throw badRequest('last_owner', 'There must always be at least one active owner.');
  }
  await tx(async (db) => {
    await q('UPDATE cc_admins SET status=$2, failed_logins=0, locked_until=NULL WHERE id=$1', [t.id, status], db);
    if (status === 'suspended') await q(`UPDATE cc_sessions SET revoked_at=now(), revoked_reason='suspended' WHERE admin_id=$1 AND revoked_at IS NULL`, [t.id], db);
    await audit(c, status === 'suspended' ? 'team.suspended' : 'team.reactivated', 'admin', t.id, { before: { status: t.status }, after: { status }, reason, db });
  });
  return c.json({ ok: true });
});

team.post('/:id/revoke-sessions', async (c) => {
  const actor = requirePerm(c, 'team.manage');
  const t = await target(c.req.param('id'));
  if (!canManageRole(actor.role, t.role) && t.id !== actor.id) throw forbidden();
  const r = await q(`UPDATE cc_sessions SET revoked_at=now(), revoked_reason='revoked_by_admin' WHERE admin_id=$1 AND revoked_at IS NULL RETURNING id`, [t.id]);
  await audit(c, 'team.sessions_revoked', 'admin', t.id, { after: { sessions: r.length } });
  return c.json({ revoked: r.length });
});

/** Account recovery: a single-use link (24 h) that sets a new password AND resets MFA enrolment. */
team.post('/:id/reset-link', async (c) => {
  const actor = requirePerm(c, 'team.manage');
  const t = await target(c.req.param('id'));
  if (t.id === actor.id) throw forbidden('Ask another owner to reset your access.');
  if (!canManageRole(actor.role, t.role)) throw forbidden();
  const { token, hash } = newAdminToken();
  await tx(async (db) => {
    await q(`UPDATE cc_admin_tokens SET used_at=now() WHERE admin_id=$1 AND used_at IS NULL`, [t.id], db);
    await q(`INSERT INTO cc_admin_tokens(admin_id, kind, token_hash, expires_at, created_by) VALUES ($1,$2,$3, now() + interval '24 hours', $4)`, [t.id, t.status === 'invited' ? 'invite' : 'reset_password', hash, actor.id], db);
    await q(`UPDATE cc_sessions SET revoked_at=now(), revoked_reason='access_reset' WHERE admin_id=$1 AND revoked_at IS NULL`, [t.id], db);
    await audit(c, 'team.access_reset_issued', 'admin', t.id, { db });
  });
  return c.json({ url: `${env.ADMIN_URL}/accept?token=${token}`, expiresInHours: 24 });
});
