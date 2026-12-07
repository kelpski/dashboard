/**
 * Bootstraps the first owner. There is no public sign-up: this prints a single-use
 * invitation link (valid 72 h) that sets the password and enrols MFA.
 *   pnpm owner:create -- --email you@roomsir.com --name "Your Name"
 */
import { parseArgs } from 'node:util';
import { env } from '../env';
import { one, pool, q, tx } from '../db';
import { migrate } from '../migrate';
import { newAdminToken } from '../routes/auth';
import { audit } from '../lib/audit';

const { values } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== '--'), options: { email: { type: 'string' }, name: { type: 'string' } } });
if (!values.email || !values.name) {
  console.error('Usage: pnpm owner:create -- --email you@roomsir.com --name "Your Name"');
  process.exit(1);
}
await migrate();
const { token, hash } = newAdminToken();
await tx(async (db) => {
  const existing = await one<any>('SELECT id, status FROM cc_admins WHERE email=$1', [values.email], db);
  if (existing?.status === 'active') throw new Error('This administrator is already active. Ask another owner for a reset link.');
  const a = existing ?? (await one<any>(`INSERT INTO cc_admins(email, full_name, role, status) VALUES ($1,$2,'owner','invited') RETURNING id`, [values.email, values.name], db));
  await q(`UPDATE cc_admin_tokens SET used_at=now() WHERE admin_id=$1 AND used_at IS NULL`, [a.id], db);
  await q(`INSERT INTO cc_admin_tokens(admin_id, kind, token_hash, expires_at) VALUES ($1,'invite',$2, now() + interval '72 hours')`, [a.id, hash], db);
  await audit(null, 'team.owner_bootstrap', 'admin', a.id, { after: { email: values.email, via: 'cli' }, db });
});
console.log(`\nOwner invitation created. Open this link within 72 hours to set a password and enrol two-factor authentication:\n\n  ${env.ADMIN_URL}/accept?token=${token}\n`);
await pool.end();
