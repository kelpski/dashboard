import { describe, it, expect, vi } from 'vitest';
import { createTracker, parseUtm, type Env } from '../src/index';

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
function fakeEnv(over: Partial<Env> & { search?: string; gpc?: boolean } = {}) {
  const local = store(); const session = store();
  let n = 0;
  const fetch = vi.fn(async () => new Response('{}'));
  const env: Env = {
    local, session, fetch: fetch as unknown as typeof globalThis.fetch,
    now: () => 1_765_000_000_000,
    uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    location: () => ({ href: `https://roomsir.com/?${over.search ?? ''}`, pathname: '/', search: over.search ?? '' }),
    referrer: () => 'https://www.google.com/search?q=x',
    privacySignal: () => over.gpc ?? false,
    onHide: () => {}, setInterval: () => 0,
    ...over,
  };
  return { env, local, session, fetch };
}
const opts = { endpoint: 'https://admin.roomsir.com/api/public/collect', platform: 'marketing' as const, batchSize: 2 };

describe('tracker', () => {
  it('stores and sends nothing before consent', async () => {
    const { env, local, fetch } = fakeEnv();
    const t = createTracker(opts, env);
    t.track('marketing_page_view'); t.track('marketing_page_view');
    await t.flush();
    expect(fetch).not.toHaveBeenCalled();
    expect(local.m.size).toBe(0);
    expect(t.anonId()).toBeNull();
  });

  it('batches consented events with attribution and no query strings', async () => {
    const { env, fetch } = fakeEnv({ search: 'utm_source=Instagram&utm_campaign=summer&email=a@b.c' });
    const t = createTracker(opts, env);
    t.setConsent(true);
    t.track('marketing_page_view');
    t.track('marketing_cta_clicked', { cta: 'hero' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const body = JSON.parse((fetch.mock.calls[0] as any)[1].body);
    expect(body.consent).toBe('analytics');
    expect(body.events).toHaveLength(2);
    expect(body.events[0].page).toBe('/');
    expect(body.events[0].utm).toEqual({ source: 'Instagram', campaign: 'summer' });
    expect(body.events[0].firstTouch.referrer).toBe('www.google.com');
    expect(JSON.stringify(body)).not.toContain('a@b.c');
    expect((fetch.mock.calls[0] as any)[1].credentials).toBe('omit');
  });

  it('Global Privacy Control overrides consent', async () => {
    const { env, fetch } = fakeEnv({ gpc: true });
    const t = createTracker(opts, env);
    t.setConsent(true);
    t.track('marketing_page_view'); t.track('marketing_page_view');
    await t.flush();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('withdrawing consent deletes identifiers and the queue', () => {
    const { env, local, session } = fakeEnv();
    const t = createTracker({ ...opts, batchSize: 10 }, env);
    t.setConsent(true);
    t.track('marketing_page_view');
    expect(t.pending()).toBe(1);
    t.setConsent(false);
    expect(t.pending()).toBe(0);
    expect(local.getItem('rs_aid')).toBeNull();
    expect(local.getItem('rs_first_touch')).toBeNull();
    expect(session.getItem('rs_sid')).toBeNull();
    expect(t.consent()).toBe('denied');
  });

  it('carries the anonymous id across domains only with consent', () => {
    const { env } = fakeEnv();
    const t = createTracker(opts, env);
    expect(t.decorateLink('https://app.roomsir.com/')).toBe('https://app.roomsir.com/');
    t.setConsent(true);
    expect(t.decorateLink('https://app.roomsir.com/')).toMatch(/rs_aid=[0-9a-f]{24}$/);
  });

  it('adopts a valid carried id on the marketplace', () => {
    const { env, local } = fakeEnv({ search: 'rs_aid=abcdef0123456789abcdef01' });
    createTracker({ ...opts, platform: 'marketplace' }, env).setConsent(true);
    expect(local.getItem('rs_aid')).toBe('abcdef0123456789abcdef01');
  });

  it('parses UTM parameters', () => {
    expect(parseUtm('?utm_source=x&utm_medium=cpc')).toEqual({ source: 'x', medium: 'cpc' });
    expect(parseUtm('?foo=1')).toBeUndefined();
  });
});
