/**
 * Demo mode (GitHub Pages): the real Control Center API (server/src) runs inside the page on an
 * in-browser PostgreSQL. window.fetch is patched so `/api/*` requests go to it. Each visitor gets
 * a private copy of the fictional demo data, stored in IndexedDB. Visitors are signed in as the
 * demo owner automatically; two-factor authentication is skipped here and only here.
 */
import { Buffer } from 'buffer';

const BASE = import.meta.env.BASE_URL;
const VERSION = __DEMO_VERSION__;
const OWNER = '00000000-0000-4000-a000-000000000001';

type App = { fetch: (req: Request) => Response | Promise<Response> };

let booting: Promise<App> | null = null;
let chain: Promise<unknown> = Promise.resolve();

/** Runs API work one request at a time (the in-browser database has one connection). */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

async function gunzip(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Could not load the demo data (${res.status})`);
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text();
}

/** Signs the visitor in as the demo owner (MFA marked verified: demo only). */
async function ensureSession() {
  const [{ q }, { sha256, randomToken }, { demoCookie }] = await Promise.all([import('./backend/db'), import('./backend/crypto'), import('./backend/cookie')]);
  const token = demoCookie.get('rs_cc');
  if (token) {
    const ok = await q(`SELECT 1 FROM cc_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > now() AND idle_expires_at > now()`, [sha256(token)]);
    if (ok.length) return;
  }
  const fresh = randomToken();
  await q(
    `INSERT INTO cc_sessions(admin_id, token_hash, mfa_verified_at, ip, user_agent, expires_at, idle_expires_at)
     VALUES ($1, $2, now(), 'demo', $3, now() + interval '12 hours', now() + interval '4 hours')`,
    [OWNER, sha256(fresh), navigator.userAgent.slice(0, 300)],
  );
  await q(`UPDATE cc_admins SET last_login_at = now() WHERE id = $1`, [OWNER]);
  demoCookie.set('rs_cc', fresh);
}

function boot(): Promise<App> {
  booting ??= (async () => {
    (globalThis as any).Buffer ??= Buffer;
    (globalThis as any).process ??= { env: { NODE_ENV: 'development' }, argv: [], cwd: () => '/' };
    const db = await import('./backend/db');
    await db.initDemoDb(VERSION, () => gunzip(`${BASE}demo/snapshot.sql.gz?v=${VERSION}`), __DEMO_T0__);
    await ensureSession();
    const { app } = await import('../../../../server/src/app');
    return app as unknown as App;
  })();
  return booting;
}

export async function installDemo() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    const req = input instanceof Request ? new Request(input, init) : new Request(url.href, init);
    const app = await boot();
    // Signing out ends the demo session; sign straight back in so the demo never shows a password form.
    if (url.pathname === '/api/auth/logout') {
      const res = await serial(async () => app.fetch(req));
      await serial(ensureSession);
      return res;
    }
    const res = await serial(async () => app.fetch(req));
    return res;
  };
  await boot();
}

export async function resetDemo() {
  const { resetDemoDb } = await import('./backend/db');
  await serial(() => resetDemoDb());
  for (const k of Object.keys(localStorage)) if (k.startsWith('rs.cc.')) localStorage.removeItem(k);
  sessionStorage.clear();
  location.assign(BASE);
}
