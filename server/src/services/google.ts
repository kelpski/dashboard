import { createSign } from 'node:crypto';
import type { Range } from '@roomsir-cc/shared';
import { env } from '../env';

/**
 * Google Analytics 4 Data API and Search Console API through a service account
 * (JWT bearer grant). The service account must be added as a Viewer on the GA4
 * property and as a user on the Search Console property. Read-only scopes.
 */
type Sa = { client_email: string; private_key: string };
let sa: Sa | null | undefined;
const account = (): Sa | null => {
  if (sa !== undefined) return sa;
  try {
    sa = env.GOOGLE_SERVICE_ACCOUNT_JSON_B64 ? JSON.parse(Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_JSON_B64, 'base64').toString('utf8')) : null;
  } catch {
    sa = null;
  }
  return sa ?? null;
};

export function googleStatus() {
  const ok = !!account();
  return {
    ga4: ok && env.GA4_PROPERTY_ID ? 'configured' : 'not_configured',
    searchConsole: ok && env.SEARCH_CONSOLE_SITE ? 'configured' : 'not_configured',
  } as const;
}

const tokens = new Map<string, { token: string; exp: number }>();
async function token(scope: string) {
  const cached = tokens.get(scope);
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const a = account();
  if (!a) throw new Error('Google service account not configured');
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: a.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(a.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const j: any = await res.json();
  if (!res.ok) throw new Error(`Google auth failed: ${j.error_description ?? j.error ?? res.status}`);
  tokens.set(scope, { token: j.access_token, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token as string;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const lastDay = (r: Range) => day(new Date(r.to.getTime() - 86_400_000));

export async function ga4Report(r: Range) {
  const t = await token('https://www.googleapis.com/auth/analytics.readonly');
  const run = async (body: object) => {
    const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${env.GA4_PROPERTY_ID}:runReport`, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j: any = await res.json();
    if (!res.ok) throw new Error(j.error?.message ?? `GA4 HTTP ${res.status}`);
    return (j.rows ?? []).map((row: any) => ({ dims: row.dimensionValues?.map((d: any) => d.value) ?? [], vals: row.metricValues.map((m: any) => Number(m.value)) }));
  };
  const dateRanges = [{ startDate: day(r.from), endDate: lastDay(r) }];
  const [totals, channels] = await Promise.all([
    run({ dateRanges, metrics: [{ name: 'totalUsers' }, { name: 'newUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }, { name: 'engagementRate' }, { name: 'averageSessionDuration' }, { name: 'bounceRate' }] }),
    run({ dateRanges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }], limit: 10 }),
  ]);
  const v = totals[0]?.vals ?? [];
  return {
    source: 'Google Analytics 4 Data API',
    note: 'GA4 data is processed with a delay of up to 24–48 hours.',
    totals: { users: v[0], newUsers: v[1], sessions: v[2], pageViews: v[3], engagementRate: v[4] != null ? v[4] * 100 : null, avgSessionSeconds: v[5], bounceRate: v[6] != null ? v[6] * 100 : null },
    channels: channels.map((x: any) => ({ channel: x.dims[0], sessions: x.vals[0] })),
  };
}

export async function searchConsoleReport(r: Range) {
  const t = await token('https://www.googleapis.com/auth/webmasters.readonly');
  const site = encodeURIComponent(env.SEARCH_CONSOLE_SITE!);
  const query = async (dimensions: string[], rowLimit = 25) => {
    const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${site}/searchAnalytics/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: day(r.from), endDate: lastDay(r), dimensions, rowLimit }),
    });
    const j: any = await res.json();
    if (!res.ok) throw new Error(j.error?.message ?? `Search Console HTTP ${res.status}`);
    return (j.rows ?? []).map((x: any) => ({ keys: x.keys ?? [], clicks: x.clicks, impressions: x.impressions, ctr: x.ctr * 100, position: x.position }));
  };
  const [totals, byDate, queries, pages, countries, devices, sitemaps] = await Promise.all([
    query([], 1),
    query(['date'], 500),
    query(['query']),
    query(['page']),
    query(['country'], 15),
    query(['device'], 5),
    fetch(`https://www.googleapis.com/webmasters/v3/sites/${site}/sitemaps`, { headers: { authorization: `Bearer ${t}` } }).then((x) => x.json()).catch(() => null),
  ]);
  return { source: 'Google Search Console API', note: 'Search Console data is usually 2–3 days behind.', totals: totals[0] ?? null, byDate, queries, pages, countries, devices, sitemaps: (sitemaps as any)?.sitemap ?? [] };
}
