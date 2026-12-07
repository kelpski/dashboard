import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { pool, one } from '../src/db';
import { app } from '../src/app';
import { signIn } from './helpers';

afterAll(() => pool.end());
const SITE = 'http://localhost:4173';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15';

function ev(over: Record<string, unknown> = {}) {
  return { eventId: randomUUID(), name: 'marketing_page_view', occurredAt: new Date().toISOString(), platform: 'marketing', sessionId: 'sess_12345678', anonId: 'anon_12345678', page: '/?email=leak', referrer: 'https://www.google.com/search?q=x', props: { section: 'hero', email: 'leak@x.com' }, ...over };
}
const send = (events: unknown[], headers: Record<string, string> = {}, consent: string = 'analytics') =>
  app.request('/api/public/collect', { method: 'POST', headers: { 'content-type': 'application/json', origin: SITE, 'user-agent': UA, ...headers }, body: JSON.stringify({ consent, events }) });

describe('event collection', () => {
  it('stores consented events once, strips query strings and unknown props', async () => {
    const e = ev();
    const r = await (await send([e, e])).json();
    expect(r.stored).toBe(1);
    const row = await one<any>('SELECT * FROM cc_events WHERE event_id=$1', [e.eventId]);
    expect(row.page).toBe('/');
    expect(row.props).toEqual({ section: 'hero' });
    expect(row.referrer_host).toBe('www.google.com');
    expect(row.device).toBe('desktop');
  });
  it('rejects other origins, missing consent, GPC and bots', async () => {
    expect((await send([ev()], { origin: 'https://evil.example' })).status).toBe(403);
    expect((await send([ev()], {}, 'none')).status).toBe(400);
    expect((await (await send([ev()], { 'sec-gpc': '1' })).json()).stored).toBe(0);
    expect((await (await send([ev()], { 'user-agent': 'Googlebot/2.1' })).json()).stored).toBe(0);
  });
  it('does not count moves between Roomsir domains as referrals', async () => {
    const e = ev({ referrer: 'https://app.roomsir.com/x' });
    await send([e]);
    expect((await one<any>('SELECT referrer_host FROM cc_events WHERE event_id=$1', [e.eventId])).referrer_host).toBeNull();
  });
  it('rejects marketplace events claimed by the marketing site and stale timestamps', async () => {
    const r = await (await send([ev({ name: 'checkout_completed' }), ev({ occurredAt: '2020-01-01T00:00:00Z' })])).json();
    expect(r.stored).toBe(0);
  });
  it('identify requires the server key', async () => {
    const r = await app.request('/api/public/identify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 'analytics', anonId: 'anon_12345678', userId: randomUUID() }) });
    expect([401, 503]).toContain(r.status);
  });
});

describe('inquiries and content', () => {
  it('accepts an inquiry with consent and drops honeypot submissions', async () => {
    const base = { kind: 'hotel_partnership', source: 'marketing', name: 'Hotel Riga', email: 'gm@hotel.test', message: 'We would like to partner.', consent: { privacyNotice: true } };
    const ok = await app.request('/api/public/inquiries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(base) });
    expect(ok.status).toBe(200);
    const bot = await app.request('/api/public/inquiries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...base, website: 'spam' }) });
    expect(bot.status).toBe(400);
  });
  it('publishes validated content only and keeps versions', async () => {
    const c = await signIn('marketing_manager');
    expect((await c.put('/api/marketing/content/marketing.hero', { headline: '<script>x</script>', subline: '', ctaLabel: 'Go' })).status).toBe(400);
    expect((await c.put('/api/marketing/content/marketing.banner', { enabled: true, text: 'Hi', link: 'javascript:alert(1)' })).status).toBe(400);
    expect((await c.put('/api/marketing/content/marketing.hero', { headline: 'Rent what you need', subline: 'Delivered to your stay.', ctaLabel: 'Open Roomsir' })).status).toBe(200);
    expect((await c.post('/api/marketing/content/marketing.hero/publish', { reason: 'Launch copy' })).status).toBe(200);
    const pub = await (await app.request('/api/public/content/marketing')).json();
    expect(pub.content['marketing.hero'].data.headline).toBe('Rent what you need');
    const support = await signIn('customer_support');
    expect((await support.post('/api/marketing/content/marketing.hero/publish', { reason: 'x' })).status).toBe(403);
  });
  it('serves feature flags for the environment', async () => {
    const r = await (await app.request('/api/public/flags')).json();
    expect(r.environment).toBe('development');
    expect(typeof r.flags.vendor_registration).toBe('boolean');
  });
});

describe('the @roomsir-cc/analytics client', () => {
  it('produces batches the collector accepts', async () => {
    const { createTracker } = await import('../../packages/analytics/src/index');
    const ls = new Map<string, string>(); const ss = new Map<string, string>();
    const mk = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    let result: any = null;
    const t = createTracker({ endpoint: '/api/public/collect', platform: 'marketing', environment: 'production', batchSize: 50 }, {
      local: mk(ls), session: mk(ss), now: () => Date.now(), uuid: () => randomUUID(),
      location: () => ({ href: `${SITE}/?utm_source=newsletter`, pathname: '/', search: '?utm_source=newsletter' }),
      referrer: () => '', privacySignal: () => false, onHide: () => {}, setInterval: () => 0,
      fetch: (async (url: string, init: RequestInit) => {
        const res = await app.request(url, { ...init, headers: { ...(init.headers as Record<string, string>), origin: SITE, 'user-agent': UA } });
        result = await res.json();
        return res;
      }) as any,
    });
    t.setConsent(true);
    t.track('marketing_page_view');
    t.track('marketing_section_view', { section: 'how-it-works' });
    t.track('scroll_depth_reached', { depth: 50 });
    await t.flush();
    expect(result).toEqual({ stored: 3, rejected: 0, duplicates: 0 });
  });
});
