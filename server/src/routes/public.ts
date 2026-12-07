import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { CLIENT_EVENTS, ALLOWED_EVENT_PROPS, MARKETING_EVENTS } from '@roomsir-cc/shared';
import { env } from '../env';
import { one, q } from '../db';
import { timingSafeEqual } from 'node:crypto';
import { body, clientIp, parse, unavailable } from '../lib/http';
import { rateLimit } from '../lib/ratelimit';

/**
 * Public, unauthenticated endpoints used by roomsir.com and app.roomsir.com:
 *  - POST /collect          consented analytics events (batched, deduplicated)
 *  - POST /identify         link an anonymous visitor to an account (server-to-server, consented)
 *  - POST /inquiries        contact / partnership forms
 *  - GET  /content/:site    published content blocks
 *  - GET  /flags            feature flags for this environment
 * Nothing here can read private data.
 */
export const publicApi = new Hono();

const origins = () => new Set([...env.CC_COLLECT_ORIGINS, env.ADMIN_URL]);
publicApi.use('*', cors({ origin: (o) => (origins().has(o) ? o : null), allowMethods: ['GET', 'POST'], allowHeaders: ['content-type'], maxAge: 86400 }));

const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime|monitor|preview|facebookexternalhit|embedly|curl|wget|python-requests|axios|go-http/i;

function deviceOf(ua: string): 'desktop' | 'mobile' | 'tablet' | 'other' {
  if (/ipad|tablet|kindle|silk/i.test(ua)) return 'tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'mobile';
  if (/windows|macintosh|linux|cros/i.test(ua)) return 'desktop';
  return 'other';
}
const osOf = (ua: string) => (/iphone|ipad|ios/i.test(ua) ? 'iOS' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac os|macintosh/i.test(ua) ? 'macOS' : /cros/i.test(ua) ? 'ChromeOS' : /linux/i.test(ua) ? 'Linux' : 'Other');
const browserOf = (ua: string) => (/edg\//i.test(ua) ? 'Edge' : /opr\/|opera/i.test(ua) ? 'Opera' : /samsungbrowser/i.test(ua) ? 'Samsung Internet' : /firefox|fxios/i.test(ua) ? 'Firefox' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'Other');

const OWN_HOSTS = /(^|\.)roomsir\.com$/;
const short = (n: number) => z.string().trim().max(n).optional();
const eventSchema = z.object({
  eventId: z.string().uuid(),
  name: z.enum(CLIENT_EVENTS),
  occurredAt: z.string().datetime({ offset: true }),
  platform: z.enum(['marketing', 'marketplace', 'ios', 'android']),
  appVersion: short(40),
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  anonId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  page: short(200),
  entityType: short(40),
  entityId: short(80),
  utm: z.object({ source: short(80), medium: short(80), campaign: short(80), content: short(80), term: short(80) }).partial().optional(),
  referrer: short(500),
  firstTouch: z.record(z.string().max(120)).optional(),
  props: z.record(z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).default({}),
});

publicApi.post('/collect', rateLimit('collect', 600, 60_000), async (c) => {
  const origin = c.req.header('origin');
  if (!origin || !origins().has(origin)) return c.json({ stored: 0, reason: 'origin' }, 403);
  const input = await body(c, z.object({ consent: z.literal('analytics'), environment: z.enum(['development', 'staging', 'production']).default('production'), events: z.array(z.unknown()).min(1).max(50) }));
  const ua = c.req.header('user-agent') ?? '';
  // Do-Not-Track / Global Privacy Control are honoured even if the site sent consent.
  if (c.req.header('sec-gpc') === '1' || c.req.header('dnt') === '1') return c.json({ stored: 0, reason: 'gpc' });
  if (BOT_RE.test(ua)) return c.json({ stored: 0, reason: 'bot' });
  const ip = clientIp(c);
  const internal = env.CC_INTERNAL_IPS.some((p) => ip.startsWith(p));
  const country = (c.req.header('cf-ipcountry') ?? c.req.header('x-vercel-ip-country') ?? '').toUpperCase().slice(0, 2) || null;
  const allowed = new Set<string>(ALLOWED_EVENT_PROPS);
  let stored = 0;
  let rejected = 0;
  for (const raw of input.events) {
    const r = eventSchema.safeParse(raw);
    if (!r.success) { rejected++; continue; }
    const e = r.data;
    if (e.platform === 'marketing' && !(MARKETING_EVENTS as readonly string[]).includes(e.name)) { rejected++; continue; }
    const occurred = new Date(e.occurredAt);
    if (Math.abs(Date.now() - occurred.getTime()) > 7 * 86_400_000) { rejected++; continue; } // stale or skewed clocks
    const props = Object.fromEntries(Object.entries(e.props).filter(([k]) => allowed.has(k)));
    let refHost: string | null = null;
    try { refHost = e.referrer ? new URL(e.referrer).hostname.toLowerCase() : null; } catch { refHost = null; }
    if (refHost && OWN_HOSTS.test(refHost)) refHost = null; // moving between Roomsir domains is not a referral
    const res = await q(
      `INSERT INTO cc_events(event_id, name, platform, environment, occurred_at, app_version, session_id, anon_id, page, entity_type, entity_id,
          utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer_host, first_touch, country, device, os, browser, is_internal, props)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) ON CONFLICT (event_id) DO NOTHING RETURNING id`,
      [e.eventId, e.name, e.platform, input.environment, occurred, e.appVersion ?? null, e.sessionId, e.anonId, e.page?.split('?')[0] ?? null, e.entityType ?? null, e.entityId ?? null,
        e.utm?.source?.toLowerCase() ?? null, e.utm?.medium?.toLowerCase() ?? null, e.utm?.campaign ?? null, e.utm?.content ?? null, e.utm?.term ?? null, refHost,
        e.firstTouch ? JSON.stringify(e.firstTouch) : null, country, deviceOf(ua), osOf(ua), browserOf(ua), internal || input.environment !== 'production', JSON.stringify(props)],
    );
    stored += res.length;
  }
  return c.json({ stored, rejected, duplicates: input.events.length - stored - rejected });
});

/**
 * Links an anonymous visitor id to a marketplace account (cross-domain attribution).
 * Server-to-server only: the marketplace API calls it after sign-in when the user
 * has granted analytics consent, authenticated with CC_IDENTIFY_KEY. Browsers
 * can't call it, so nobody can attach their activity to someone else's account.
 */
publicApi.post('/identify', rateLimit('identify', 120, 60_000), async (c) => {
  if (!env.CC_IDENTIFY_KEY) throw unavailable('not_configured', 'Identity linking is not configured.');
  const given = c.req.header('x-cc-identify-key') ?? '';
  if (given.length !== env.CC_IDENTIFY_KEY.length || !timingSafeEqual(Buffer.from(given), Buffer.from(env.CC_IDENTIFY_KEY))) return c.json({ ok: false }, 401);
  const i = await body(c, z.object({ consent: z.literal('analytics'), anonId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), userId: z.string().uuid(), firstTouch: z.record(z.string().max(120)).optional() }));
  const u = await one('SELECT 1 FROM users WHERE id=$1 AND deleted_at IS NULL', [i.userId]);
  if (!u) return c.json({ ok: false });
  await q(`INSERT INTO cc_identity_links(anon_id, user_id, first_touch) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [i.anonId, i.userId, i.firstTouch ? JSON.stringify(i.firstTouch) : null]);
  return c.json({ ok: true });
});

publicApi.post('/inquiries', rateLimit('inquiry', 10, 10 * 60_000), async (c) => {
  const i = await body(c, z.object({
    kind: z.enum(['general', 'hotel_partnership', 'vendor_partnership', 'support', 'feedback', 'business']),
    source: z.enum(['marketing', 'marketplace']),
    name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(200), company: z.string().trim().max(160).optional(), phone: z.string().trim().max(40).optional(),
    subject: z.string().trim().max(200).optional(), message: z.string().trim().min(5).max(5000),
    consent: z.object({ privacyNotice: z.literal(true), version: z.string().max(40).optional() }),
    website: z.string().max(0).optional(), // honeypot: must stay empty
  }));
  const r = await one<any>(`INSERT INTO cc_inquiries(kind, source, name, email, company, phone, subject, message, consent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [i.kind, i.source, i.name, i.email, i.company ?? null, i.phone ?? null, i.subject ?? null, i.message, JSON.stringify({ ...i.consent, at: new Date(), ip: clientIp(c) })]);
  return c.json({ received: true, id: r.id });
});

publicApi.get('/content/:site', async (c) => {
  const site = parse(z.enum(['marketing', 'marketplace']), c.req.param('site'));
  const rows = await q<any>(`SELECT key, published, published_version, published_at FROM cc_content WHERE site=$1 AND published IS NOT NULL`, [site]);
  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return c.json({ content: Object.fromEntries(rows.map((r) => [r.key, { data: r.published, version: r.published_version, publishedAt: r.published_at }])) });
});

publicApi.get('/flags', async (c: Context) => {
  const rows = await q<any>(`SELECT key, enabled FROM cc_feature_flags WHERE environment=$1`, [env.CC_ENVIRONMENT]);
  c.header('Cache-Control', 'public, max-age=30');
  return c.json({ environment: env.CC_ENVIRONMENT, flags: Object.fromEntries(rows.map((r) => [r.key, r.enabled])) });
});
