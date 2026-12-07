import { env } from '../env';
import { ApiError, unavailable } from '../lib/http';

/**
 * Marketplace admin bridge.
 *
 * Refunds, payouts and rental status changes must run through the marketplace
 * API's own business logic (Stripe refunds, inventory release, the fulfilment
 * status machine, customer/vendor notifications). Re-implementing them here
 * would create a second, drifting copy. Instead the Control Center calls the
 * marketplace's existing admin endpoints (/api/admin/*) as a dedicated service
 * administrator account. The Control Center has already checked the human
 * administrator's permission and records the action in its own audit log.
 */
let cookie: string | null = null;

export const bridgeConfigured = () => Boolean(env.MARKETPLACE_API_URL && env.MARKETPLACE_SERVICE_EMAIL && env.MARKETPLACE_SERVICE_PASSWORD);

async function login() {
  const res = await fetch(`${env.MARKETPLACE_API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'roomsir' },
    body: JSON.stringify({ email: env.MARKETPLACE_SERVICE_EMAIL, password: env.MARKETPLACE_SERVICE_PASSWORD }),
  });
  if (!res.ok) throw unavailable('bridge_login_failed', `The marketplace API rejected the service account (HTTP ${res.status}).`);
  const set = res.headers.getSetCookie?.() ?? [];
  const s = set.map((x) => x.split(';')[0]).find((x) => x.startsWith('rs_session='));
  if (!s) throw unavailable('bridge_login_failed', 'The marketplace API did not return a session.');
  cookie = s;
}

export async function marketplaceAdmin<T = any>(method: 'GET' | 'POST', path: string, payload?: unknown): Promise<T> {
  if (!bridgeConfigured())
    throw unavailable('bridge_not_configured', 'This action runs through the marketplace API, which is not connected. Set MARKETPLACE_API_URL and the service account (see docs/integrations.md).');
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!cookie) await login();
    const res = await fetch(`${env.MARKETPLACE_API_URL}/admin${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-requested-with': 'roomsir', cookie: cookie! },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (res.status === 401 && attempt === 0) {
      cookie = null;
      continue;
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status >= 500 ? 502 : res.status, json?.error?.code ?? 'marketplace_error', json?.error?.message ?? `Marketplace API error (HTTP ${res.status}).`);
    return json as T;
  }
  throw unavailable('bridge_unavailable', 'Marketplace API unavailable.');
}
