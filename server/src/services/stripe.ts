import { env, stripeMode } from '../env';

/**
 * Read-only Stripe access with a restricted key. The Control Center never
 * creates charges, refunds or transfers directly: those go through the
 * marketplace API (see services/bridge.ts). Test and live mode are labelled.
 */
export function stripeStatus() {
  return env.STRIPE_READ_KEY
    ? { status: 'configured' as const, mode: stripeMode, dashboard: stripeMode === 'live' ? 'https://dashboard.stripe.com' : 'https://dashboard.stripe.com/test' }
    : { status: 'not_configured' as const, mode: null, dashboard: null };
}

export async function stripeGet(path: string, params: Record<string, string> = {}) {
  if (!env.STRIPE_READ_KEY) throw new Error('Stripe not configured');
  const url = new URL(`https://api.stripe.com${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { authorization: `Bearer ${env.STRIPE_READ_KEY}` } });
  const j: any = await res.json();
  if (!res.ok) throw new Error(j.error?.message ?? `Stripe HTTP ${res.status}`);
  return j;
}
