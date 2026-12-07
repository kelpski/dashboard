import type { ClientEventName } from '@roomsir-cc/shared';

/**
 * Roomsir first-party analytics client.
 *
 * Privacy rules (enforced here, and again by the Control Center API):
 *  - Nothing is stored or sent until the visitor grants analytics consent.
 *  - Global Privacy Control / Do Not Track turn tracking off even after consent.
 *  - No cookies. Identifiers are random, live in localStorage/sessionStorage,
 *    and are deleted when consent is withdrawn.
 *  - Only whitelisted property keys are accepted server-side; never put names,
 *    emails, phone numbers or free text typed by the visitor into props.
 *  - Query strings are stripped from page paths.
 */
export type Platform = 'marketing' | 'marketplace' | 'ios' | 'android';
export type Props = Record<string, string | number | boolean | null>;

export interface TrackerOptions {
  /** e.g. https://admin.roomsir.com/api/public/collect */
  endpoint: string;
  platform: Platform;
  environment?: 'development' | 'staging' | 'production';
  appVersion?: string;
  /** Batch size that triggers an immediate send. Default 20 (server max 50). */
  batchSize?: number;
  /** Flush interval in ms. Default 5000. */
  flushMs?: number;
  /** Session idle timeout in minutes. Default 30. */
  sessionMinutes?: number;
  debug?: boolean;
}

/** The browser surface the tracker uses; injectable for tests and non-browser runtimes. */
export interface Env {
  local: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  fetch: typeof fetch;
  now: () => number;
  uuid: () => string;
  location: () => { href: string; pathname: string; search: string };
  referrer: () => string;
  privacySignal: () => boolean;
  onHide: (fn: () => void) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
}

interface QueuedEvent {
  eventId: string; name: ClientEventName; occurredAt: string; platform: Platform; appVersion?: string;
  sessionId: string; anonId: string; page?: string; entityType?: string; entityId?: string;
  utm?: Record<string, string>; referrer?: string; firstTouch?: Record<string, string>; props: Props;
}

const K = { consent: 'rs_analytics_consent', anon: 'rs_aid', first: 'rs_first_touch', session: 'rs_sid', seen: 'rs_sid_seen' };
const UTM_KEYS = ['source', 'medium', 'campaign', 'content', 'term'] as const;
/** Query parameter used to carry the anonymous id from roomsir.com to the marketplace. */
export const CROSS_DOMAIN_PARAM = 'rs_aid';

const randomId = (uuid: () => string) => uuid().replace(/-/g, '').slice(0, 24);

export function browserEnv(): Env {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return {
    local: localStorage,
    session: sessionStorage,
    fetch: (...a) => fetch(...a),
    now: () => Date.now(),
    uuid: () => crypto.randomUUID(),
    location: () => window.location,
    referrer: () => document.referrer,
    privacySignal: () => nav.globalPrivacyControl === true || nav.doNotTrack === '1',
    onHide: (fn) => {
      addEventListener('pagehide', fn);
      document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && fn());
    },
    setInterval: (fn, ms) => setInterval(fn, ms),
  };
}

export function parseUtm(search: string): Record<string, string> | undefined {
  const p = new URLSearchParams(search);
  const out: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = p.get(`utm_${k}`);
    if (v) out[k] = v.slice(0, 80);
  }
  return Object.keys(out).length ? out : undefined;
}

export function createTracker(opts: TrackerOptions, env: Env = browserEnv()) {
  const batchSize = Math.min(opts.batchSize ?? 20, 50);
  const queue: QueuedEvent[] = [];
  let utm: Record<string, string> | undefined;
  let referrer: string | undefined;
  const log = (...a: unknown[]) => opts.debug && console.debug('[rs-analytics]', ...a);

  const consented = () => env.local.getItem(K.consent) === 'granted';
  const allowed = () => consented() && !env.privacySignal();

  function anonId(): string {
    let id = env.local.getItem(K.anon);
    if (!id) { id = randomId(env.uuid); env.local.setItem(K.anon, id); }
    return id;
  }

  function sessionId(): string {
    const idle = (opts.sessionMinutes ?? 30) * 60_000;
    const last = Number(env.session.getItem(K.seen) ?? 0);
    let id = env.session.getItem(K.session);
    if (!id || env.now() - last > idle) { id = randomId(env.uuid); env.session.setItem(K.session, id); }
    env.session.setItem(K.seen, String(env.now()));
    return id;
  }

  /** Captures UTM, referrer and a cross-domain id from the landing URL (only once consented). */
  function captureLanding() {
    const loc = env.location();
    const params = new URLSearchParams(loc.search);
    const carried = params.get(CROSS_DOMAIN_PARAM);
    if (carried && /^[A-Za-z0-9_-]{8,64}$/.test(carried) && !env.local.getItem(K.anon)) env.local.setItem(K.anon, carried);
    utm = parseUtm(loc.search);
    referrer = env.referrer() || undefined;
    if (!env.local.getItem(K.first)) {
      const ft: Record<string, string> = { landing: loc.pathname.slice(0, 120), at: new Date(env.now()).toISOString() };
      if (utm) for (const [k, v] of Object.entries(utm)) ft[`utm_${k}`] = v;
      if (referrer) { try { ft.referrer = new URL(referrer).hostname; } catch { /* ignore */ } }
      env.local.setItem(K.first, JSON.stringify(ft));
    }
  }

  async function flush(): Promise<void> {
    if (!queue.length) return;
    if (!allowed()) { queue.length = 0; return; }
    const events = queue.splice(0, 50);
    try {
      await env.fetch(opts.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ consent: 'analytics', environment: opts.environment ?? 'production', events }),
        keepalive: true,
        credentials: 'omit',
      });
      log('sent', events.length);
    } catch (e) {
      // Analytics must never break the site; drop the batch (event ids make any resend safe, but we don't retry).
      log('send failed', e);
    }
    if (queue.length) return flush();
  }

  function track(name: ClientEventName, props: Props = {}, entity?: { type: string; id: string }) {
    if (!allowed()) return;
    const loc = env.location();
    let firstTouch: Record<string, string> | undefined;
    try { firstTouch = JSON.parse(env.local.getItem(K.first) ?? 'null') ?? undefined; } catch { firstTouch = undefined; }
    queue.push({
      eventId: env.uuid(), name, occurredAt: new Date(env.now()).toISOString(), platform: opts.platform, appVersion: opts.appVersion,
      sessionId: sessionId(), anonId: anonId(), page: loc.pathname.slice(0, 200), entityType: entity?.type, entityId: entity?.id,
      utm, referrer, firstTouch, props,
    });
    log('queued', name, props);
    if (queue.length >= batchSize) void flush();
  }

  /** Call from the consent banner. Withdrawing deletes every stored identifier and the unsent queue. */
  function setConsent(granted: boolean) {
    if (granted) {
      env.local.setItem(K.consent, 'granted');
      captureLanding();
    } else {
      env.local.setItem(K.consent, 'denied');
      for (const k of [K.anon, K.first]) env.local.removeItem(k);
      for (const k of [K.session, K.seen]) env.session.removeItem(k);
      queue.length = 0;
    }
  }

  /** Appends the anonymous id to a marketplace link so the journey can be followed across domains (consented visitors only). */
  function decorateLink(href: string): string {
    if (!allowed()) return href;
    try {
      const u = new URL(href);
      u.searchParams.set(CROSS_DOMAIN_PARAM, anonId());
      return u.toString();
    } catch { return href; }
  }

  if (allowed()) captureLanding();
  env.setInterval(() => void flush(), opts.flushMs ?? 5000);
  env.onHide(() => void flush());

  return {
    track,
    flush,
    setConsent,
    decorateLink,
    consent: (): 'granted' | 'denied' | 'unset' => (env.local.getItem(K.consent) as 'granted' | 'denied' | null) ?? 'unset',
    /** Exposed so the marketplace can pass it to its API for server-side identity linking (/api/public/identify). */
    anonId: () => (allowed() ? anonId() : null),
    pending: () => queue.length,
  };
}
export type Tracker = ReturnType<typeof createTracker>;

/**
 * Marketing-site helpers. Each observes the DOM and reports once per page view.
 * Sections are elements with data-rs-section="name".
 */
export function observeSections(t: Tracker, root: ParentNode = document) {
  const seen = new Set<string>();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const name = (e.target as HTMLElement).dataset.rsSection;
      if (e.isIntersecting && name && !seen.has(name)) { seen.add(name); t.track('marketing_section_view', { section: name }); }
    }
  }, { threshold: 0.5 });
  root.querySelectorAll<HTMLElement>('[data-rs-section]').forEach((el) => io.observe(el));
  return () => io.disconnect();
}

export function observeScrollDepth(t: Tracker, marks = [25, 50, 75, 90, 100]) {
  const hit = new Set<number>();
  const onScroll = () => {
    const h = document.documentElement;
    const depth = ((h.scrollTop + innerHeight) / h.scrollHeight) * 100;
    for (const m of marks) if (depth >= m && !hit.has(m)) { hit.add(m); t.track('scroll_depth_reached', { depth: m }); }
  };
  addEventListener('scroll', onScroll, { passive: true });
  return () => removeEventListener('scroll', onScroll);
}
