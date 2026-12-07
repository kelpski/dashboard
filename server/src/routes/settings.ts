import { Hono } from 'hono';
import { z } from 'zod';
import { env } from '../env';
import { one, q, tx } from '../db';
import { body, notFound } from '../lib/http';
import { perm, requirePerm } from '../lib/auth';
import { audit } from '../lib/audit';

/**
 * Platform settings and feature flags. Each setting has a schema and a version
 * history. The marketplace reads them from GET /api/public/flags (flags) and,
 * once integrated, from the settings it needs; until then a setting is labelled
 * with where it currently takes effect.
 */
export const settings = new Hono();

type Def = { label: string; group: string; schema: z.ZodTypeAny; effect: string; default: unknown };
const money = z.number().int().min(0);
export const SETTINGS: Record<string, Def> = {
  'platform.supported_countries': { group: 'Markets', label: 'Supported countries (ISO codes)', schema: z.array(z.string().length(2)).max(60), effect: 'Reference for expansion planning. Active markets are the marketplace countries/destinations.', default: [] },
  'platform.supported_currencies': { group: 'Markets', label: 'Supported currencies', schema: z.array(z.string().length(3)).min(1), effect: 'Reporting. The marketplace charges in EUR only today.', default: ['EUR'] },
  'platform.default_currency': { group: 'Markets', label: 'Reporting currency', schema: z.string().length(3), effect: 'Control Center reporting', default: 'EUR' },
  'platform.supported_languages': { group: 'Markets', label: 'Supported languages', schema: z.array(z.string().min(2).max(5)), effect: 'Reference', default: ['en'] },
  'platform.default_language': { group: 'Markets', label: 'Default language', schema: z.string().min(2).max(5), effect: 'Reference', default: 'en' },
  'commission.default_bps': { group: 'Commerce', label: 'Default commission (basis points, 1500 = 15%)', schema: z.number().int().min(0).max(5000), effect: 'New vendors. The marketplace currently reads DEFAULT_COMMISSION_BPS from its environment; keep both in step.', default: 1500 },
  'rentals.min_days': { group: 'Commerce', label: 'Minimum rental days (platform floor)', schema: z.number().int().min(1).max(30), effect: 'Policy reference; products set their own minimum in the marketplace.', default: 1 },
  'rentals.max_days': { group: 'Commerce', label: 'Maximum rental days (platform ceiling)', schema: z.number().int().min(1).max(365), effect: 'Policy reference', default: 60 },
  'cancellation.policy': { group: 'Policies', label: 'Cancellation rules', schema: z.string().max(4000), effect: 'Published policy text; enforced rules live in the marketplace (docs/rental-policy.md).', default: '' },
  'deposit.policy': { group: 'Policies', label: 'Deposit policy', schema: z.string().max(4000), effect: 'Policy text', default: '' },
  'delivery.policy': { group: 'Policies', label: 'Delivery policy', schema: z.string().max(4000), effect: 'Policy text', default: '' },
  'vendors.require_documents': { group: 'Moderation', label: 'Require business documents for vendor approval', schema: z.boolean(), effect: 'Control Center approval checklist', default: true },
  'products.moderation': { group: 'Moderation', label: 'Moderate new products before publication', schema: z.boolean(), effect: 'The marketplace reads PRODUCT_MODERATION from its environment; keep both in step.', default: false },
  'finance.refund_limit_without_owner': { group: 'Finance', label: 'Refunds above this amount (cents) need an owner', schema: money, effect: 'Enforced by the Control Center API', default: 50000 },
  'notifications.ops_email': { group: 'Notifications', label: 'Operations alert email', schema: z.string().email().or(z.literal('')), effect: 'Reference', default: '' },
  'backups.policy': { group: 'Infrastructure', label: 'Backup policy (provider, frequency, retention, PITR)', schema: z.object({ provider: z.string().max(80), frequency: z.string().max(80), retentionDays: z.number().int().min(1).max(3650), pointInTimeRecovery: z.boolean(), notes: z.string().max(1000) }), effect: 'Documentation shown on the Backups page', default: null },
};

settings.get('/', perm('settings.view'), async (c) => {
  const rows = await q<any>(`SELECT s.key, s.value, s.version, s.updated_at, a.full_name updated_by FROM cc_settings s LEFT JOIN cc_admins a ON a.id=s.updated_by`);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return c.json({
    settings: Object.entries(SETTINGS).map(([key, d]) => ({ key, label: d.label, group: d.group, effect: d.effect, value: byKey.get(key)?.value ?? d.default, isDefault: !byKey.has(key), version: byKey.get(key)?.version ?? 0, updatedAt: byKey.get(key)?.updated_at ?? null, updatedBy: byKey.get(key)?.updated_by ?? null })),
  });
});
settings.put('/:key', async (c) => {
  const a = requirePerm(c, 'settings.manage');
  const d = SETTINGS[c.req.param('key')];
  if (!d) throw notFound('Setting');
  const i = await body(c, z.object({ value: d.schema, reason: z.string().trim().min(3).max(300) }));
  await tx(async (db) => {
    const cur = await one<any>('SELECT value, version FROM cc_settings WHERE key=$1 FOR UPDATE', [c.req.param('key')], db);
    const version = (cur?.version ?? 0) + 1;
    await q(`INSERT INTO cc_settings(key, value, version, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (key) DO UPDATE SET value=$2, version=$3, updated_by=$4, updated_at=now()`, [c.req.param('key'), JSON.stringify(i.value), version, a.id], db);
    await q(`INSERT INTO cc_setting_versions(key, version, value, changed_by, reason) VALUES ($1,$2,$3,$4,$5)`, [c.req.param('key'), version, JSON.stringify(i.value), a.id, i.reason], db);
    await audit(c, 'settings.changed', 'cc_settings', c.req.param('key'), { before: cur?.value ?? d.default, after: i.value, reason: i.reason, db });
  });
  return c.json({ ok: true });
});
settings.get('/:key/history', perm('settings.view'), async (c) => {
  return c.json({ versions: await q(`SELECT v.version, v.value, v.reason, v.created_at, a.full_name changed_by FROM cc_setting_versions v LEFT JOIN cc_admins a ON a.id=v.changed_by WHERE v.key=$1 ORDER BY v.version DESC`, [c.req.param('key')]) });
});

settings.get('/flags/all', perm('settings.view'), async (c) => {
  const rows = await q(`SELECT f.key, f.environment, f.enabled, f.description, f.updated_at, a.full_name updated_by FROM cc_feature_flags f LEFT JOIN cc_admins a ON a.id=f.updated_by ORDER BY f.key, f.environment`);
  return c.json({ flags: rows, currentEnvironment: env.CC_ENVIRONMENT, note: 'Flags switch features on or off; they never replace permission checks. The marketplace must read /api/public/flags to honour them.' });
});
settings.put('/flags/:key/:environment', async (c) => {
  requirePerm(c, 'settings.manage');
  const i = await body(c, z.object({ enabled: z.boolean(), reason: z.string().trim().min(3).max(300) }));
  const envName = c.req.param('environment');
  if (!['development', 'staging', 'production'].includes(envName)) throw notFound('Environment');
  const a = c.get('admin')!;
  const r = await tx(async (db) => {
    const before = await one<any>(`SELECT enabled FROM cc_feature_flags WHERE key=$1 AND environment=$2 FOR UPDATE`, [c.req.param('key'), envName], db);
    if (!before) throw notFound('Flag');
    const r = await one(`UPDATE cc_feature_flags SET enabled=$3, updated_by=$4, updated_at=now() WHERE key=$1 AND environment=$2 RETURNING *`, [c.req.param('key'), envName, i.enabled, a.id], db);
    await audit(c, 'flag.changed', 'cc_feature_flags', `${c.req.param('key')}@${envName}`, { before, after: { enabled: i.enabled }, reason: i.reason, db });
    return r;
  });
  return c.json({ flag: r });
});
