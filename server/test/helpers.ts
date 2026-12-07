import { randomUUID } from 'node:crypto';
import type { Role } from '@roomsir-cc/shared';
import { app } from '../src/app';
import { one, q } from '../src/db';
import { encrypt, hashPassword, newTotpSecret, totp } from '../src/lib/crypto';

export const ADMIN = 'http://localhost:5174';
export const PASSWORD = 'correct horse battery staple';

export class Client {
  cookie = '';
  async req(method: string, path: string, json?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { origin: ADMIN, 'x-requested-with': 'roomsir-cc', ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (json !== undefined) h['content-type'] = 'application/json';
    const res = await app.request(path, { method, headers: h, body: json === undefined ? undefined : JSON.stringify(json) });
    const set = res.headers.get('set-cookie');
    if (set) {
      const m = /(rs_cc=)([^;]*)/.exec(set);
      if (m) this.cookie = m[2] ? `rs_cc=${m[2]}` : '';
    }
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* csv etc. */ }
    return { status: res.status, data, headers: res.headers };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b: unknown = {}) => this.req('POST', p, b);
  put = (p: string, b: unknown = {}) => this.req('PUT', p, b);
}

/** Creates an active administrator with MFA enrolled. */
export async function makeAdmin(role: Role, opts: { mfa?: boolean } = {}) {
  const email = `${role}-${randomUUID().slice(0, 8)}@test.roomsir.com`;
  const secret = newTotpSecret();
  const a = await one<any>(
    `INSERT INTO cc_admins(email, full_name, role, status, password_hash, mfa_secret_enc, mfa_enabled_at) VALUES ($1,$2,$3,'active',$4,$5,$6) RETURNING id`,
    [email, `Test ${role}`, role, await hashPassword(PASSWORD), opts.mfa === false ? null : encrypt(secret), opts.mfa === false ? null : new Date()],
  );
  return { id: a.id as string, email, secret };
}

/** Full sign-in: password, then a TOTP code. */
export async function signIn(role: Role) {
  const a = await makeAdmin(role);
  const c = new Client();
  const r = await c.post('/api/auth/login', { email: a.email, password: PASSWORD });
  if (r.data.next !== 'mfa') throw new Error('login failed ' + JSON.stringify(r.data));
  await q('UPDATE cc_admins SET mfa_last_step=NULL WHERE id=$1', [a.id]);
  const v = await c.post('/api/auth/mfa/verify', { code: totp(a.secret) });
  if (v.status !== 200) throw new Error('mfa failed ' + JSON.stringify(v.data));
  return Object.assign(c, { admin: a });
}

export async function makeUser(name = 'Anna Berzina') {
  return one<any>(`INSERT INTO users(email, full_name, phone, email_verified_at) VALUES ($1,$2,'+37120000000', now()) RETURNING id, email`, [`${randomUUID().slice(0, 8)}@customer.test`, name]);
}
