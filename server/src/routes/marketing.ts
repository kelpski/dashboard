import { Hono } from 'hono';
import { z } from 'zod';
import { one, q, tx } from '../db';
import { body, notFound, badRequest, conflict } from '../lib/http';
import { perm, requirePerm } from '../lib/auth';
import { audit } from '../lib/audit';
import { CONTENT_SCHEMAS, CONTENT_DEFAULTS } from '../services/content';

export const marketing = new Hono();

// ───────────── discount codes (validated server-side by the marketplace at checkout) ─────────────
const codeInput = z.object({
  code: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Letters, digits, - and _ only.'),
  kind: z.enum(['percent', 'fixed']), value: z.number().int().positive(), currency: z.string().length(3).default('EUR'),
  minSubtotal: z.number().int().min(0).nullish(), maxDiscount: z.number().int().positive().nullish(), maxRedemptions: z.number().int().positive().nullish(),
  perUserLimit: z.number().int().positive().nullish(), startsAt: z.string().datetime({ offset: true }).nullish(), endsAt: z.string().datetime({ offset: true }).nullish(),
  description: z.string().max(300).nullish(), isActive: z.boolean().default(true),
}).refine((v) => v.kind !== 'percent' || v.value <= 100, { message: 'A percentage discount cannot exceed 100%.', path: ['value'] })
  .refine((v) => !v.startsAt || !v.endsAt || v.startsAt < v.endsAt, { message: 'End must be after start.', path: ['endsAt'] });

marketing.post('/discount-codes', async (c) => {
  requirePerm(c, 'marketing.manage');
  const i = await body(c, codeInput);
  const r = await one<any>(`INSERT INTO discount_codes(code, kind, value, currency, min_subtotal, max_discount, max_redemptions, per_user_limit, starts_at, ends_at, description, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [i.code, i.kind, i.value, i.currency.toUpperCase(), i.minSubtotal ?? null, i.maxDiscount ?? null, i.maxRedemptions ?? null, i.perUserLimit ?? null, i.startsAt ?? null, i.endsAt ?? null, i.description ?? null, i.isActive])
    .catch((e) => { if (e.code === '23505') throw conflict('code_taken', 'That code already exists.'); throw e; });
  await audit(c, 'promotion.code_created', 'discount_codes', r.id, { after: r });
  return c.json({ code: r });
});
marketing.post('/discount-codes/:id/active', async (c) => {
  requirePerm(c, 'marketing.manage');
  const { active } = await body(c, z.object({ active: z.boolean() }));
  const r = await one(`UPDATE discount_codes SET is_active=$2 WHERE id=$1 RETURNING id, code, is_active`, [c.req.param('id'), active]);
  if (!r) throw notFound('Code');
  await audit(c, active ? 'promotion.code_enabled' : 'promotion.code_disabled', 'discount_codes', c.req.param('id'), { after: r });
  return c.json({ code: r });
});

// ───────────── campaigns ─────────────
const campaignInput = z.object({
  name: z.string().trim().min(2).max(120), channel: z.string().trim().min(2).max(40), utmSource: z.string().max(80).nullish(), utmMedium: z.string().max(80).nullish(),
  utmCampaign: z.string().trim().max(80).regex(/^[a-z0-9_.-]+$/i).nullish(), startsOn: z.string().date().nullish(), endsOn: z.string().date().nullish(),
  status: z.enum(['planned', 'active', 'paused', 'ended']).default('active'), notes: z.string().max(2000).nullish(),
});
marketing.post('/campaigns', async (c) => {
  const a = requirePerm(c, 'marketing.manage');
  const i = await body(c, campaignInput);
  const r = await one<any>(`INSERT INTO cc_campaigns(name, channel, utm_source, utm_medium, utm_campaign, starts_on, ends_on, status, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [i.name, i.channel, i.utmSource ?? null, i.utmMedium ?? null, i.utmCampaign ?? null, i.startsOn ?? null, i.endsOn ?? null, i.status, i.notes ?? null, a.id])
    .catch((e) => { if (e.code === '23505') throw conflict('utm_taken', 'Another campaign uses that utm_campaign.'); throw e; });
  await audit(c, 'campaign.created', 'cc_campaigns', r.id, { after: r });
  return c.json({ campaign: r });
});
marketing.patch('/campaigns/:id', async (c) => {
  requirePerm(c, 'marketing.manage');
  const i = await body(c, campaignInput.partial());
  const r = await one(`UPDATE cc_campaigns SET name=coalesce($2,name), channel=coalesce($3,channel), status=coalesce($4,status), ends_on=coalesce($5,ends_on), notes=coalesce($6,notes) WHERE id=$1 RETURNING *`,
    [c.req.param('id'), i.name ?? null, i.channel ?? null, i.status ?? null, i.endsOn ?? null, i.notes ?? null]);
  if (!r) throw notFound('Campaign');
  await audit(c, 'campaign.updated', 'cc_campaigns', c.req.param('id'), { after: i });
  return c.json({ campaign: r });
});
/** Manual daily spend/metrics entry (when no ad-platform integration is connected). */
marketing.put('/campaigns/:id/metrics', async (c) => {
  requirePerm(c, 'finance.expenses');
  const i = await body(c, z.object({ day: z.string().date(), spend: z.number().int().min(0), impressions: z.number().int().min(0).nullish(), clicks: z.number().int().min(0).nullish() }));
  const r = await one(`INSERT INTO cc_campaign_metrics(campaign_id, day, spend, impressions, clicks, source) VALUES ($1,$2,$3,$4,$5,'manual')
     ON CONFLICT (campaign_id, day) DO UPDATE SET spend=$3, impressions=$4, clicks=$5, source='manual', updated_at=now() RETURNING *`,
    [c.req.param('id'), i.day, i.spend, i.impressions ?? null, i.clicks ?? null]).catch((e) => { if (e.code === '23503') throw notFound('Campaign'); throw e; });
  await audit(c, 'campaign.metrics_recorded', 'cc_campaigns', c.req.param('id'), { after: i });
  return c.json({ metrics: r });
});
marketing.get('/campaigns/:id/metrics', perm('marketing.view'), async (c) => {
  return c.json({ metrics: await q(`SELECT * FROM cc_campaign_metrics WHERE campaign_id=$1 ORDER BY day DESC`, [c.req.param('id')]) });
});

// ───────────── marketplace merchandising ─────────────
marketing.post('/collections/:id/active', async (c) => {
  requirePerm(c, 'content.publish');
  const { active } = await body(c, z.object({ active: z.boolean() }));
  const r = await one(`UPDATE collections SET is_active=$2 WHERE id=$1 RETURNING id, title, is_active`, [c.req.param('id'), active]);
  if (!r) throw notFound('Collection');
  await audit(c, 'content.collection_toggled', 'collections', c.req.param('id'), { after: r });
  return c.json({ collection: r });
});
marketing.post('/announcements', async (c) => {
  requirePerm(c, 'content.publish');
  const i = await body(c, z.object({
    title: z.string().trim().min(2).max(120), body: z.string().max(500).nullish(), ctaLabel: z.string().max(40).nullish(),
    ctaLink: z.string().max(300).regex(/^(\/|https:\/\/)/, 'Use a site path (/...) or an https link.').nullish(),
    serviceAreaId: z.string().uuid().nullish(), startsAt: z.string().datetime({ offset: true }).nullish(), endsAt: z.string().datetime({ offset: true }).nullish(), isActive: z.boolean().default(true),
  }));
  const r = await one<any>(`INSERT INTO campaigns(title, body, cta_label, cta_link, service_area_id, starts_at, ends_at, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [i.title, i.body ?? null, i.ctaLabel ?? null, i.ctaLink ?? null, i.serviceAreaId ?? null, i.startsAt ?? null, i.endsAt ?? null, i.isActive]);
  await audit(c, 'content.announcement_created', 'campaigns', r.id, { after: r });
  return c.json({ announcement: r });
});
marketing.post('/announcements/:id/active', async (c) => {
  requirePerm(c, 'content.publish');
  const { active } = await body(c, z.object({ active: z.boolean() }));
  const r = await one(`UPDATE campaigns SET is_active=$2 WHERE id=$1 RETURNING id, title, is_active`, [c.req.param('id'), active]);
  if (!r) throw notFound('Announcement');
  await audit(c, 'content.announcement_toggled', 'campaigns', c.req.param('id'), { after: r });
  return c.json({ announcement: r });
});

// ───────────── website & marketplace content (structured, versioned) ─────────────
marketing.get('/content', perm('marketing.view'), async (c) => {
  const rows = await q<any>(`SELECT c.*, a.full_name draft_by, p.full_name published_by_name FROM cc_content c LEFT JOIN cc_admins a ON a.id=c.draft_updated_by LEFT JOIN cc_admins p ON p.id=c.published_by`);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return c.json({
    blocks: Object.entries(CONTENT_SCHEMAS).map(([key, s]) => {
      const r = byKey.get(key);
      return {
        key, site: s.site, label: s.label, help: s.help, fields: s.fields,
        draft: r?.draft ?? CONTENT_DEFAULTS[key], published: r?.published ?? null, publishedVersion: r?.published_version ?? 0,
        publishedAt: r?.published_at ?? null, publishedBy: r?.published_by_name ?? null, draftUpdatedAt: r?.draft_updated_at ?? null, draftBy: r?.draft_by ?? null,
        hasUnpublishedChanges: !r ? false : JSON.stringify(r.draft) !== JSON.stringify(r.published),
      };
    }),
  });
});
marketing.put('/content/:key', async (c) => {
  const a = requirePerm(c, 'marketing.manage');
  const s = CONTENT_SCHEMAS[c.req.param('key')];
  if (!s) throw notFound('Content block');
  const data = await body(c, s.schema);
  await q(`INSERT INTO cc_content(key, site, label, draft, draft_updated_by) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (key) DO UPDATE SET draft=$4, draft_updated_by=$5, draft_updated_at=now()`, [c.req.param('key'), s.site, s.label, JSON.stringify(data), a.id]);
  await audit(c, 'content.draft_saved', 'cc_content', c.req.param('key'));
  return c.json({ ok: true });
});
marketing.post('/content/:key/publish', async (c) => {
  const a = requirePerm(c, 'content.publish');
  const key = c.req.param('key');
  const s = CONTENT_SCHEMAS[key];
  if (!s) throw notFound('Content block');
  const v = await tx(async (db) => {
    const r = await one<any>('SELECT * FROM cc_content WHERE key=$1 FOR UPDATE', [key], db);
    if (!r) throw badRequest('no_draft', 'Save a draft first.');
    s.schema.parse(r.draft); // re-validate before it reaches public sites
    const version = r.published_version + 1;
    await q(`INSERT INTO cc_content_versions(key, version, data, published_by) VALUES ($1,$2,$3,$4)`, [key, version, JSON.stringify(r.draft), a.id], db);
    await q(`UPDATE cc_content SET published=draft, published_version=$2, published_by=$3, published_at=now() WHERE key=$1`, [key, version, a.id], db);
    await audit(c, 'content.published', 'cc_content', key, { before: r.published, after: r.draft, db });
    return version;
  });
  return c.json({ version: v });
});
marketing.get('/content/:key/versions', perm('marketing.view'), async (c) => {
  return c.json({ versions: await q(`SELECT v.version, v.data, v.created_at, a.full_name published_by FROM cc_content_versions v LEFT JOIN cc_admins a ON a.id=v.published_by WHERE v.key=$1 ORDER BY v.version DESC LIMIT 50`, [c.req.param('key')]) });
});
/** Rollback = copy an old version into the draft; publishing it is a separate, deliberate step. */
marketing.post('/content/:key/restore/:version', async (c) => {
  const a = requirePerm(c, 'marketing.manage');
  const v = await one<any>(`SELECT data FROM cc_content_versions WHERE key=$1 AND version=$2`, [c.req.param('key'), Number(c.req.param('version'))]);
  if (!v) throw notFound('Version');
  await q(`UPDATE cc_content SET draft=$2, draft_updated_by=$3, draft_updated_at=now() WHERE key=$1`, [c.req.param('key'), JSON.stringify(v.data), a.id]);
  await audit(c, 'content.version_restored_to_draft', 'cc_content', c.req.param('key'), { after: { version: Number(c.req.param('version')) } });
  return c.json({ ok: true });
});
