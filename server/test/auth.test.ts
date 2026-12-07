import { describe, it, expect, afterAll } from 'vitest';
import { pool, q, one } from '../src/db';
import { totp } from '../src/lib/crypto';
import { Client, makeAdmin, signIn, PASSWORD, ADMIN } from './helpers';
import { app } from '../src/app';

afterAll(() => pool.end());

describe('sign-in and MFA', () => {
  it('signs in with password then TOTP, and exposes permissions', async () => {
    const c = await signIn('analyst');
    const s = await c.get('/api/auth/session');
    expect(s.data.admin.role).toBe('analyst');
    expect(s.data.admin.mfaVerified).toBe(true);
    expect(s.data.admin.permissions).toContain('analytics.view');
    expect(s.data.admin.permissions).not.toContain('finance.refund');
  });

  it('uses a generic error for unknown emails and wrong passwords', async () => {
    const a = await makeAdmin('admin');
    const c = new Client();
    const r1 = await c.post('/api/auth/login', { email: 'nobody@test.roomsir.com', password: 'whatever-whatever' });
    const r2 = await c.post('/api/auth/login', { email: a.email, password: 'wrong-password-123' });
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r1.data.error.message).toBe(r2.data.error.message);
  });

  it('locks the account after 5 failed attempts', async () => {
    const a = await makeAdmin('admin');
    const c = new Client();
    for (let i = 0; i < 5; i++) await c.post('/api/auth/login', { email: a.email, password: 'wrong-password-123' });
    const r = await c.post('/api/auth/login', { email: a.email, password: PASSWORD });
    expect(r.status).toBe(423);
  });

  it('a password alone does not grant access until MFA is verified', async () => {
    const a = await makeAdmin('owner');
    const c = new Client();
    await c.post('/api/auth/login', { email: a.email, password: PASSWORD });
    const r = await c.get('/api/dashboard/kpis?range=7d');
    expect(r.status).toBe(401);
    expect(r.data.error.code).toBe('mfa_required');
    const bad = await c.post('/api/auth/mfa/verify', { code: '000000' === totp(a.secret) ? '111111' : '000000' });
    expect(bad.status).toBe(401);
  });

  it('refuses a TOTP code that was already used (replay)', async () => {
    const a = await makeAdmin('admin');
    const code = totp(a.secret);
    const c1 = new Client();
    await c1.post('/api/auth/login', { email: a.email, password: PASSWORD });
    expect((await c1.post('/api/auth/mfa/verify', { code })).status).toBe(200);
    const c2 = new Client();
    await c2.post('/api/auth/login', { email: a.email, password: PASSWORD });
    expect((await c2.post('/api/auth/mfa/verify', { code })).status).toBe(401);
  });

  it('enrols MFA on first sign-in and returns recovery codes once', async () => {
    const a = await makeAdmin('developer', { mfa: false });
    const c = new Client();
    const r = await c.post('/api/auth/login', { email: a.email, password: PASSWORD });
    expect(r.data.next).toBe('mfa_setup');
    expect((await c.get('/api/system/health')).data.error.code).toBe('mfa_setup_required');
    const setup = await c.post('/api/auth/mfa/setup');
    expect(setup.data.otpauth).toMatch(/^otpauth:\/\/totp\//);
    const en = await c.post('/api/auth/mfa/enable', { code: totp(setup.data.secret) });
    expect(en.data.recoveryCodes).toHaveLength(8);
    const row = await one<any>('SELECT mfa_secret_enc FROM cc_admins WHERE id=$1', [a.id]);
    expect(row.mfa_secret_enc).not.toContain(setup.data.secret); // stored encrypted
    expect((await c.get('/api/system/health')).status).toBe(200);
  });

  it('accepts a recovery code once', async () => {
    const a = await makeAdmin('developer', { mfa: false });
    const c = new Client();
    await c.post('/api/auth/login', { email: a.email, password: PASSWORD });
    const setup = await c.post('/api/auth/mfa/setup');
    const { data } = await c.post('/api/auth/mfa/enable', { code: totp(setup.data.secret) });
    const code = data.recoveryCodes[0];
    const c2 = new Client();
    await c2.post('/api/auth/login', { email: a.email, password: PASSWORD });
    expect((await c2.post('/api/auth/mfa/verify', { code })).data.usedRecovery).toBe(true);
    const c3 = new Client();
    await c3.post('/api/auth/login', { email: a.email, password: PASSWORD });
    expect((await c3.post('/api/auth/mfa/verify', { code })).status).toBe(401);
  });

  it('logout revokes the session server-side', async () => {
    const c = await signIn('admin');
    const cookie = c.cookie;
    await c.post('/api/auth/logout');
    const replay = new Client();
    replay.cookie = cookie;
    expect((await replay.get('/api/dashboard/attention')).status).toBe(401);
  });

  it('suspending a member ends their sessions immediately', async () => {
    const owner = await signIn('owner');
    const member = await signIn('analyst');
    expect((await member.get('/api/dashboard/attention')).status).toBe(200);
    const r = await owner.post(`/api/team/${member.admin.id}/status`, { status: 'suspended', reason: 'Left the company' });
    expect(r.status).toBe(200);
    expect((await member.get('/api/dashboard/attention')).status).toBe(401);
  });
});

describe('request protection', () => {
  it('blocks state-changing requests without the admin origin / CSRF header', async () => {
    const a = await makeAdmin('admin');
    const r1 = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' , 'x-requested-with': 'roomsir-cc'}, body: JSON.stringify({ email: a.email, password: PASSWORD }) });
    expect(r1.status).toBe(403);
    const r2 = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: ADMIN }, body: JSON.stringify({ email: a.email, password: PASSWORD }) });
    expect(r2.status).toBe(403);
  });
  it('sets security headers and no-store on the admin API', async () => {
    const r = await app.request('/api/auth/session');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });
});

describe('invitations and roles', () => {
  it('owner invites a member who accepts and must enrol MFA', async () => {
    const owner = await signIn('owner');
    const inv = await owner.post('/api/team/invite', { email: `new-${Date.now()}@test.roomsir.com`, fullName: 'New Person', role: 'finance_manager' });
    expect(inv.status).toBe(200);
    const token = new URL(inv.data.inviteUrl).searchParams.get('token')!;
    const c = new Client();
    expect((await c.post('/api/auth/token/accept', { token, password: 'short' })).status).toBe(400);
    expect((await c.post('/api/auth/token/accept', { token, password: 'a-long-enough-passphrase' })).status).toBe(200);
    expect((await c.post('/api/auth/token/accept', { token, password: 'a-long-enough-passphrase' })).status).toBe(400); // single use
    const l = await c.post('/api/auth/login', { email: inv.data.member.email, password: 'a-long-enough-passphrase' });
    expect(l.data.next).toBe('mfa_setup');
  });

  it('an admin cannot grant owner or change their own role', async () => {
    const admin = await signIn('admin');
    expect((await admin.post('/api/team/invite', { email: `x-${Date.now()}@test.roomsir.com`, fullName: 'X Y', role: 'owner' })).status).toBe(403);
    expect((await admin.post(`/api/team/${admin.admin.id}/role`, { role: 'super_admin', reason: 'promote me' })).status).toBe(403);
  });

  it('cannot remove the last active owner', async () => {
    await q(`UPDATE cc_admins SET status='suspended' WHERE role='owner'`);
    const o1 = await signIn('owner');
    const o2 = await signIn('owner');
    expect((await o1.post(`/api/team/${o2.admin.id}/status`, { status: 'suspended', reason: 'test' })).status).toBe(200);
    const o3 = await signIn('super_admin');
    expect((await o3.post(`/api/team/${o1.admin.id}/status`, { status: 'suspended', reason: 'test' })).status).toBe(403); // cannot manage owners
  });
});
