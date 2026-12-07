import { env } from '../env';
import { one, q, pool } from '../db';
import { stripeStatus } from './stripe';

/** Monitored services. A service without a URL is reported as not configured, never as up. */
export const SERVICES = [
  { key: 'marketing', name: 'Marketing website (roomsir.com)', target: () => env.MARKETING_URL },
  { key: 'marketplace', name: 'Marketplace (app.roomsir.com)', target: () => env.MARKETPLACE_URL },
  { key: 'marketplace_api', name: 'Marketplace API', target: () => (env.MARKETPLACE_API_URL ? `${env.MARKETPLACE_API_URL}/health` : undefined) },
  { key: 'admin', name: 'Control Center (admin.roomsir.com)', target: () => env.ADMIN_URL },
  { key: 'database', name: 'Database', target: () => 'postgres' },
  { key: 'stripe', name: 'Stripe API', target: () => (stripeStatus().status === 'configured' ? 'https://api.stripe.com/v1/balance' : undefined) },
  { key: 'email', name: 'Email provider (Resend)', target: () => (env.RESEND_API_KEY ? 'https://api.resend.com/domains' : undefined) },
  { key: 'workflows', name: 'Marketplace job worker', target: () => 'jobs' },
].map((s) => ({ key: s.key, name: s.name, configured: Boolean(s.target()), _target: s.target }));

async function timed(url: string, headers: Record<string, string> = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'roomsir-control-center-health', ...headers }, signal: AbortSignal.timeout(10_000), redirect: 'follow' });
    const ms = Math.round(performance.now() - t0);
    return { status: res.ok ? (ms > 3000 ? 'degraded' : 'operational') : res.status >= 500 ? 'down' : 'degraded', response_ms: ms, http_status: res.status, detail: res.ok ? null : `HTTP ${res.status}` } as const;
  } catch (e: any) {
    return { status: 'down', response_ms: Math.round(performance.now() - t0), http_status: null, detail: String(e?.cause?.code ?? e?.name ?? e?.message ?? e).slice(0, 200) } as const;
  }
}

export async function runHealthChecks() {
  const results = [];
  for (const s of SERVICES) {
    const target = s._target();
    let r: { status: string; response_ms: number | null; http_status: number | null; detail: string | null };
    if (!target) r = { status: 'not_configured', response_ms: null, http_status: null, detail: null };
    else if (s.key === 'database') {
      const t0 = performance.now();
      try { await pool.query('SELECT 1'); r = { status: 'operational', response_ms: Math.round(performance.now() - t0), http_status: null, detail: null }; }
      catch (e: any) { r = { status: 'down', response_ms: null, http_status: null, detail: e.message }; }
    } else if (s.key === 'workflows') {
      const w = await one<any>(`SELECT max(updated_at) at, count(*) FILTER (WHERE status='pending' AND run_at < now() - interval '10 minutes')::int backlog FROM jobs WHERE status IN ('done','pending')`);
      const age = w?.at ? (Date.now() - new Date(w.at).getTime()) / 60_000 : null;
      r = age == null ? { status: 'down', response_ms: null, http_status: null, detail: 'No completed jobs found' }
        : { status: age > 15 ? 'down' : w.backlog > 20 ? 'degraded' : 'operational', response_ms: null, http_status: null, detail: `Last job ${Math.round(age)} min ago; ${w.backlog} overdue` };
    } else if (s.key === 'stripe') r = await timed(target, { authorization: `Bearer ${env.STRIPE_READ_KEY}` });
    else if (s.key === 'email') r = await timed(target, { authorization: `Bearer ${env.RESEND_API_KEY}` });
    else r = await timed(target);
    await q(`INSERT INTO cc_health_checks(service, status, response_ms, http_status, detail) VALUES ($1,$2,$3,$4,$5)`, [s.key, r.status, r.response_ms, r.http_status, r.detail]);
    results.push({ service: s.key, ...r });
  }
  // keep 30 days
  await q(`DELETE FROM cc_health_checks WHERE checked_at < now() - interval '30 days'`);
  return results;
}

export function startHealthMonitor(intervalMs = 5 * 60_000) {
  const t = setInterval(() => void runHealthChecks().catch((e) => console.error('[health]', e)), intervalMs);
  setTimeout(() => void runHealthChecks().catch((e) => console.error('[health]', e)), 5_000);
  return () => clearInterval(t);
}
