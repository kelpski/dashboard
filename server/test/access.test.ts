import { describe, it, expect, afterAll } from 'vitest';
import { pool, q, one } from '../src/db';
import { signIn, makeUser } from './helpers';
import { RESOURCES } from '../src/services/resources';
import { ROLES, can } from '@roomsir-cc/shared';

afterAll(() => pool.end());

describe('RBAC', () => {
  it('an analyst cannot refund, manage the team or read the database monitor', async () => {
    const c = await signIn('analyst');
    expect((await c.post('/api/finance/orders/00000000-0000-0000-0000-000000000000/refund', { amount: 100, reason: 'x', confirm: true })).status).toBe(403);
    expect((await c.post('/api/team/invite', { email: 'a@b.co', fullName: 'A B', role: 'analyst' })).status).toBe(403);
    expect((await c.get('/api/system/database')).status).toBe(403);
    expect((await c.get('/api/analytics/website?range=7d')).status).toBe(200);
  });
  it('customer support cannot see finance', async () => {
    const c = await signIn('customer_support');
    expect((await c.get('/api/finance/overview?range=30d')).status).toBe(403);
    expect((await c.get('/api/resources/payouts')).status).toBe(403);
    expect((await c.get('/api/resources/tickets')).status).toBe(200);
  });
  it('the resource list only offers tables the role may read', async () => {
    for (const role of ROLES) {
      const c = await signIn(role);
      const r = await c.get('/api/resources');
      const keys = r.data.resources.map((x: any) => x.key);
      for (const res of RESOURCES) expect(keys.includes(res.key)).toBe(can(role, res.perm));
    }
  });
  it('every resource query runs against the real schema', async () => {
    const c = await signIn('owner');
    for (const res of RESOURCES) {
      const r = await c.get(`/api/resources/${res.key}?pageSize=5`);
      expect(r.status, `${res.key}: ${JSON.stringify(r.data)}`).toBe(200);
    }
  });
});

describe('data protection', () => {
  it('masks customer PII unless the role has customers.pii', async () => {
    const u = await makeUser('Anna Berzina');
    const analyst = await signIn('analyst');
    const owner = await signIn('owner');
    const a = await analyst.get(`/api/resources/customers?search=${encodeURIComponent('Anna')}`);
    const o = await owner.get(`/api/resources/customers?search=${encodeURIComponent('Anna')}`);
    if (a.status === 200) {
      const row = a.data.rows.find((r: any) => r.id === u.id);
      expect(row.email).not.toBe(u.email);
      expect(a.data.piiMasked).toBe(true);
    } else expect(a.status).toBe(403);
    expect(o.data.rows.find((r: any) => r.id === u.id).email).toBe(u.email);
  });

  it('rejects unknown sort columns and treats filters as data, not SQL', async () => {
    const c = await signIn('owner');
    const r1 = await c.get(`/api/resources/customers?sort=${encodeURIComponent('created_at; DROP TABLE users')}`);
    expect([200, 400]).toContain(r1.status);
    const r2 = await c.get(`/api/resources/customers?search=${encodeURIComponent("' OR 1=1 --")}`);
    expect(r2.status).toBe(200);
    expect(r2.data.rows).toHaveLength(0);
    const r3 = await c.get(`/api/resources/customers?f.status=${encodeURIComponent("active' OR '1'='1")}`);
    expect([200, 400]).toContain(r3.status);
    if (r3.status === 200) expect(r3.data.rows).toHaveLength(0);
    expect(await one('SELECT 1 FROM users LIMIT 1')).toBeTruthy();
  });

  it('never returns password hashes from record views', async () => {
    const u = await makeUser();
    await q(`UPDATE users SET password_hash='scrypt$16384$abc$def' WHERE id=$1`, [u.id]);
    const c = await signIn('owner');
    const r = await c.get(`/api/resources/customers/record/${u.id}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.data)).not.toContain('scrypt$');
  });

  it('CSV export is audited and neutralises spreadsheet formulas', async () => {
    await makeUser('=HYPERLINK("http://evil")');
    const c = await signIn('owner');
    const r = await c.get('/api/resources/customers/export');
    expect(r.status).toBe(200);
    expect(r.data).toContain(`"'=HYPERLINK`);
    const log = await one<any>(`SELECT * FROM cc_audit_log WHERE action='data.exported' AND admin_id=$1`, [c.admin.id]);
    expect(log).toBeTruthy();
  });

  it('the audit log cannot be edited or deleted', async () => {
    await expect(q(`UPDATE cc_audit_log SET action='x'`)).rejects.toThrow();
    await expect(q(`DELETE FROM cc_audit_log`)).rejects.toThrow();
    await expect(q(`TRUNCATE cc_audit_log`)).rejects.toThrow();
  });

  it('settings changes are versioned with a reason and audited', async () => {
    const c = await signIn('owner');
    expect((await c.put('/api/settings/commission.default_bps', { value: 99999, reason: 'too high' })).status).toBe(400);
    expect((await c.put('/api/settings/commission.default_bps', { value: 1200, reason: 'Launch pricing' })).status).toBe(200);
    const h = await c.get('/api/settings/commission.default_bps/history');
    expect(h.data.versions[0]).toMatchObject({ value: 1200, reason: 'Launch pricing' });
    const analyst = await signIn('analyst');
    expect((await analyst.put('/api/settings/commission.default_bps', { value: 1, reason: 'nope' })).status).toBe(403);
  });
});

describe('dashboard', () => {
  it('returns every KPI, with null for analytics that have no data', async () => {
    const c = await signIn('owner');
    const r = await c.get('/api/dashboard/kpis?range=30d&series=gbv,bookings');
    expect(r.status).toBe(200);
    expect(r.data.metrics.find((m: any) => m.key === 'gbv').series.length).toBeGreaterThan(0);
    for (const m of r.data.metrics) expect(m).toHaveProperty('value');
    expect((await c.get('/api/dashboard/attention')).status).toBe(200);
    expect((await c.get('/api/insights')).status).toBe(200);
  });
  it('all analytics endpoints run', async () => {
    const c = await signIn('owner');
    for (const p of ['website', 'website/sections', 'website/conversions', 'marketplace', 'products', 'demand', 'retention', 'journey', 'geo', 'campaigns', 'seo', 'native', 'activity']) {
      const r = await c.get(`/api/analytics/${p}?range=30d`);
      expect(r.status, `${p}: ${JSON.stringify(r.data).slice(0, 300)}`).toBe(200);
    }
  });
  it('finance, system and marketing pages run without integrations', async () => {
    const c = await signIn('owner');
    for (const p of ['/api/finance/overview?range=30d', '/api/finance/stripe', '/api/finance/bridge', '/api/system/integrations', '/api/system/workflows', '/api/system/database', '/api/system/backups', '/api/system/deployments', '/api/system/errors', '/api/marketing/content', '/api/team', '/api/team/roles', '/api/settings', '/api/settings/flags/all', '/api/reports']) {
      const r = await c.get(p);
      expect(r.status, `${p}: ${JSON.stringify(r.data).slice(0, 300)}`).toBe(200);
    }
  });
  it('stripe reports not configured instead of inventing numbers', async () => {
    const c = await signIn('owner');
    const r = await c.get('/api/finance/stripe');
    expect(JSON.stringify(r.data)).toContain('not_configured');
  });
});
