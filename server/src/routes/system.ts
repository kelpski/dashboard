import { Hono } from 'hono';
import { z } from 'zod';
import { env, stripeMode } from '../env';
import { one, q, pool } from '../db';
import { body, badRequest, notFound } from '../lib/http';
import { perm, requirePerm } from '../lib/auth';
import { audit } from '../lib/audit';
import { migrationStatus } from '../migrate';
import { bridgeConfigured } from '../services/bridge';
import { stripeStatus } from '../services/stripe';
import { googleStatus } from '../services/google';
import { runHealthChecks, SERVICES } from '../services/health';

export const system = new Hono();
system.use('*', perm('system.view'));

system.get('/health', async (c) => {
  const latest = await q(`SELECT DISTINCT ON (service) service, status, response_ms, http_status, detail, checked_at FROM cc_health_checks ORDER BY service, checked_at DESC`);
  const history = await q(
    `SELECT service, date_trunc('hour', checked_at) AS hour, round(avg(response_ms)) avg_ms, count(*) FILTER (WHERE status IN ('down','degraded'))::int failures, count(*)::int checks
       FROM cc_health_checks WHERE checked_at > now() - interval '7 days' AND status <> 'not_configured' GROUP BY 1,2 ORDER BY 2`,
  );
  const incidents = await q(`SELECT service, status, detail, checked_at FROM cc_health_checks WHERE status IN ('down','degraded') ORDER BY checked_at DESC LIMIT 50`);
  return c.json({ services: SERVICES.map((s) => ({ ...s, latest: latest.find((l: any) => l.service === s.key) ?? null })), history, incidents, schedule: 'Checks run every 5 minutes while the Control Center API is running, and on demand.' });
});

system.post('/health/run', async (c) => {
  requirePerm(c, 'system.operate');
  const results = await runHealthChecks();
  await audit(c, 'system.health_check_run', 'system', null);
  return c.json({ results });
});

system.get('/integrations', async (c) => {
  const lastWebhook = await one<any>(`SELECT max(received_at) at, count(*) FILTER (WHERE processed_at IS NULL AND received_at < now() - interval '10 minutes')::int stuck FROM stripe_events`);
  const lastEmail = await one<any>(`SELECT max(created_at) at, count(*) FILTER (WHERE status='failed' AND created_at > now() - interval '7 days')::int failed, count(*) FILTER (WHERE status='logged')::int logged FROM email_outbox`);
  const lastEvent = await one<any>(`SELECT max(received_at) at FROM cc_events`);
  const lastDiscord = await one<any>(`SELECT max(updated_at) FILTER (WHERE status='done') at, count(*) FILTER (WHERE status='failed')::int failed FROM jobs WHERE kind='discord'`);
  const g = googleStatus();
  const st = stripeStatus();
  const item = (key: string, name: string, status: string, o: Partial<{ lastSync: unknown; freshness: string; permissions: string; errors: string | null; requirements: string; mode: string | null; dashboard: string | null }> = {}) =>
    ({ key, name, status, lastSync: null, freshness: null, permissions: null, errors: null, requirements: null, mode: null, dashboard: null, ...o });
  return c.json({
    integrations: [
      item('database', 'PostgreSQL (shared Roomsir database)', 'connected', { lastSync: new Date(), freshness: 'Live', permissions: 'Read/write on core and cc_* tables', requirements: 'DATABASE_URL' }),
      item('marketplace_bridge', 'Marketplace admin API', bridgeConfigured() ? 'configured' : 'not_configured', { permissions: 'Marketplace admin role (service account)', requirements: 'MARKETPLACE_API_URL, MARKETPLACE_SERVICE_EMAIL, MARKETPLACE_SERVICE_PASSWORD', freshness: 'On demand' }),
      item('stripe', 'Stripe', st.status, { mode: st.mode, dashboard: st.dashboard, lastSync: lastWebhook?.at ?? null, freshness: 'Webhooks: real time; balances: on demand', errors: lastWebhook?.stuck ? `${lastWebhook.stuck} webhook events not processed after 10 minutes` : null, permissions: 'Restricted key, read-only', requirements: 'STRIPE_READ_KEY (rk_live_… / rk_test_…). Webhooks are received by the marketplace API.' }),
      item('stripe_connect', 'Stripe Connect', st.status, { mode: st.mode, permissions: 'Read connected accounts', requirements: 'Same restricted key with Connect read access' }),
      item('ga4', 'Google Analytics 4', g.ga4, { freshness: '24–48 h processing delay', permissions: 'Viewer on the GA4 property', requirements: 'GOOGLE_SERVICE_ACCOUNT_JSON_B64, GA4_PROPERTY_ID' }),
      item('search_console', 'Google Search Console', g.searchConsole, { freshness: '2–3 days behind', permissions: 'Restricted user on the property', requirements: 'GOOGLE_SERVICE_ACCOUNT_JSON_B64, SEARCH_CONSOLE_SITE' }),
      item('first_party_analytics', 'Roomsir first-party analytics', lastEvent?.at ? 'receiving' : 'waiting_for_events', { lastSync: lastEvent?.at ?? null, freshness: 'Near real time (consented visitors only)', requirements: 'Add packages/analytics tracker to roomsir.com and app.roomsir.com; CC_COLLECT_ORIGINS' }),
      item('google_places', 'Google Places', 'managed_by_marketplace', { requirements: 'GOOGLE_PLACES_API_KEY on the marketplace API (status visible in its /api/health)' }),
      item('github', 'GitHub', env.GITHUB_TOKEN ? 'configured' : 'not_configured', { permissions: 'Fine-grained, read-only: Contents, Actions, Deployments', requirements: 'GITHUB_TOKEN, GITHUB_REPOS' }),
      item('hosting', 'Hosting / deployments', env.GITHUB_TOKEN ? 'via_github' : 'not_configured', { requirements: 'Deployment status is read from GitHub deployments and Actions' }),
      item('email', 'Email (Resend)', env.RESEND_API_KEY ? 'configured' : 'not_configured', { lastSync: lastEmail?.at ?? null, errors: lastEmail?.failed ? `${lastEmail.failed} failed emails in 7 days` : lastEmail?.logged ? 'The marketplace has logged emails to the outbox without sending them (no Resend key on the marketplace API)' : null, requirements: 'RESEND_API_KEY (read-only use for delivery stats)' }),
      item('discord', 'Discord', env.DISCORD_ALERTS_WEBHOOK_URL ? 'configured' : 'not_configured', { lastSync: lastDiscord?.at ?? null, errors: lastDiscord?.failed ? `${lastDiscord.failed} failed marketplace Discord jobs` : null, requirements: 'DISCORD_ALERTS_WEBHOOK_URL (Control Center alerts); marketplace uses its own webhooks' }),
      item('sentry', 'Sentry error monitoring', env.SENTRY_AUTH_TOKEN && env.SENTRY_ORG ? 'configured' : 'not_configured', { permissions: 'project:read, event:read', requirements: 'SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECTS; add the Sentry SDK to each app' }),
      item('app_store_connect', 'App Store Connect', 'not_available', { requirements: 'Available once a Roomsir iOS app is published' }),
      item('google_play', 'Google Play Console', 'not_available', { requirements: 'Available once a Roomsir Android app is published' }),
    ],
    environment: env.CC_ENVIRONMENT,
    stripeMode,
  });
});

/** Marketplace background workflows (jobs table), summarised per kind. */
system.get('/workflows', async (c) => {
  const kinds = await q(
    `SELECT kind, count(*) FILTER (WHERE status='pending')::int pending, count(*) FILTER (WHERE status='running')::int running,
            count(*) FILTER (WHERE status='failed')::int failed, count(*) FILTER (WHERE status='done' AND updated_at > now() - interval '24 hours')::int done_24h,
            max(updated_at) FILTER (WHERE status='done') last_success, min(run_at) FILTER (WHERE status='pending') next_run,
            round(avg(extract(epoch FROM updated_at - coalesce(locked_at, run_at))) FILTER (WHERE status='done' AND updated_at > now() - interval '24 hours')::numeric, 2) avg_seconds,
            sum(attempts - 1) FILTER (WHERE attempts > 1 AND updated_at > now() - interval '7 days')::int retries_7d
       FROM jobs GROUP BY kind ORDER BY kind`,
  );
  const failures = await q(`SELECT id, kind, attempts, max_attempts, last_error, updated_at, payload->>'template' template FROM jobs WHERE status='failed' ORDER BY updated_at DESC LIMIT 50`);
  const worker = await one<any>(`SELECT max(updated_at) last_activity FROM jobs WHERE status='done'`);
  const stale = !worker?.last_activity || Date.now() - new Date(worker.last_activity).getTime() > 5 * 60_000;
  return c.json({
    workflows: kinds,
    failures,
    worker: { lastActivity: worker?.last_activity ?? null, healthy: !stale, note: stale ? 'No job completed in the last 5 minutes. The marketplace worker may be stopped (RUN_WORKER or the worker process).' : null },
    descriptions: {
      email: 'Transactional emails (order confirmation, payment, reminders, vendor notices)',
      discord: 'Discord notifications',
      'tick.release_reservations': 'Releases expired inventory holds (every minute)',
      'tick.expire_orders': 'Expires unpaid checkouts (every minute)',
      'tick.lifecycle': 'Rental lifecycle transitions and auto-completion (every 15 min)',
      'tick.reminders': 'Delivery, expiry, collection and overdue reminders (every 15 min)',
      'tick.payouts': 'Releases due vendor payouts (every 15 min)',
    },
  });
});

/** Re-queues a failed job. Marketplace jobs are idempotent (dedupe keys and guarded state changes). */
const RETRYABLE = new Set(['email', 'discord', 'tick.release_reservations', 'tick.expire_orders', 'tick.lifecycle', 'tick.reminders', 'tick.payouts']);
system.post('/workflows/:id/retry', async (c) => {
  requirePerm(c, 'system.operate');
  const { reason } = await body(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const j = await one<any>(`SELECT id, kind, status FROM jobs WHERE id=$1`, [Number(c.req.param('id'))]);
  if (!j) throw notFound('Job');
  if (j.status !== 'failed') throw badRequest('not_failed', 'Only failed jobs can be retried.');
  if (!RETRYABLE.has(j.kind)) throw badRequest('not_retryable', 'This workflow is not marked as safe to retry.');
  await q(`UPDATE jobs SET status='pending', attempts=0, run_at=now(), locked_at=NULL WHERE id=$1 AND status='failed'`, [j.id]);
  await audit(c, 'workflow.retried', 'jobs', String(j.id), { after: { kind: j.kind }, reason });
  return c.json({ ok: true });
});

/** Database monitoring from PostgreSQL's own statistics views. */
system.get('/database', async (c) => {
  requirePerm(c, 'database.view');
  const [size, tables, conns, settings, slow, activity, migrations, dbStats] = await Promise.all([
    one<any>(`SELECT pg_database_size(current_database())::bigint bytes, current_database() name, version() version`),
    q(`SELECT relname AS table, n_live_tup::bigint rows, pg_total_relation_size(relid)::bigint bytes, seq_scan::bigint, idx_scan::bigint, n_dead_tup::bigint dead_rows, last_autovacuum, last_autoanalyze
         FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 60`),
    one<any>(`SELECT count(*)::int total, count(*) FILTER (WHERE state='active')::int active, count(*) FILTER (WHERE state='idle in transaction')::int idle_in_tx,
                     (SELECT setting::int FROM pg_settings WHERE name='max_connections') max FROM pg_stat_activity WHERE datname = current_database()`),
    q(`SELECT name, setting, unit FROM pg_settings WHERE name IN ('shared_buffers','work_mem','max_connections','statement_timeout','log_min_duration_statement')`),
    q(`SELECT query, calls::bigint, round(mean_exec_time::numeric, 2) mean_ms, round(total_exec_time::numeric) total_ms FROM pg_stat_statements ORDER BY mean_exec_time DESC LIMIT 15`).catch(() => null),
    q(`SELECT application_name app, state, count(*)::int n, max(now() - query_start) longest FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1,2 ORDER BY 3 DESC`),
    migrationStatus(),
    one<any>(`SELECT xact_commit::bigint commits, xact_rollback::bigint rollbacks, deadlocks::bigint, blks_hit::bigint, blks_read::bigint, temp_bytes::bigint, stats_reset FROM pg_stat_database WHERE datname = current_database()`),
  ]);
  const t0 = performance.now();
  await pool.query('SELECT 1');
  const latencyMs = Math.round((performance.now() - t0) * 10) / 10;
  return c.json({
    size, tables, connections: conns, settings, activity, migrations, latencyMs,
    stats: { ...dbStats, cacheHitRatio: dbStats.blks_hit + dbStats.blks_read ? (dbStats.blks_hit / (dbStats.blks_hit + dbStats.blks_read)) * 100 : null },
    slowQueries: slow,
    slowQueriesNote: slow ? null : 'Enable the pg_stat_statements extension on the database to see slow queries.',
    apiVolume: await q(`SELECT date_trunc('hour', created_at) AS hour, count(*)::int n FROM cc_audit_log WHERE created_at > now() - interval '24 hours' GROUP BY 1 ORDER BY 1`),
  });
});

/**
 * Backups are a property of the database provider. The Control Center records
 * what it can verify and documents the procedure; it never exposes backup files
 * and offers no restore button (restores are run by the owner in the provider console).
 */
system.get('/backups', async (c) => {
  const policy = await one<any>(`SELECT value FROM cc_settings WHERE key='backups.policy'`);
  const lastVerified = await one<any>(`SELECT created_at, admin_email, after FROM cc_audit_log WHERE action='backup.verified' ORDER BY created_at DESC LIMIT 1`);
  return c.json({
    status: policy ? 'documented' : 'not_configured',
    policy: policy?.value ?? null,
    lastVerified,
    provider: 'Not connected. Backups are managed in the database provider (for example Supabase, Neon, RDS or a managed Postgres host).',
    runbook: '/docs/backups.md',
  });
});
system.post('/backups/verified', async (c) => {
  requirePerm(c, 'settings.manage');
  const i = await body(c, z.object({ recoveryPoint: z.string().max(80), restoredTo: z.enum(['staging', 'scratch']), notes: z.string().max(1000).optional() }));
  await audit(c, 'backup.verified', 'system', 'backups', { after: i });
  return c.json({ ok: true });
});

// ───────────── GitHub deployments ─────────────
async function gh(path: string) {
  const res = await fetch(`https://api.github.com${path}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'roomsir-control-center' } });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return res.json() as Promise<any>;
}
system.get('/deployments', async (c) => {
  if (!env.GITHUB_TOKEN) return c.json({ status: 'not_configured', repos: env.GITHUB_REPOS });
  const repos = await Promise.all(env.GITHUB_REPOS.map(async (repo) => {
    try {
      const [info, commits, runs, deployments] = await Promise.all([
        gh(`/repos/${repo}`),
        gh(`/repos/${repo}/commits?per_page=10`),
        gh(`/repos/${repo}/actions/runs?per_page=10`).catch(() => ({ workflow_runs: [] })),
        gh(`/repos/${repo}/deployments?per_page=10`).catch(() => []),
      ]);
      const deps = await Promise.all((deployments as any[]).map(async (d) => {
        const st = await gh(`/repos/${repo}/deployments/${d.id}/statuses?per_page=1`).catch(() => []);
        return { id: d.id, environment: d.environment, ref: d.ref, sha: d.sha.slice(0, 7), createdAt: d.created_at, state: st[0]?.state ?? 'unknown', url: st[0]?.environment_url ?? null };
      }));
      return {
        repo, defaultBranch: info.default_branch, pushedAt: info.pushed_at, url: info.html_url,
        commits: commits.map((x: any) => ({ sha: x.sha.slice(0, 7), message: x.commit.message.split('\n')[0], author: x.commit.author?.name, date: x.commit.author?.date, url: x.html_url })),
        runs: runs.workflow_runs.map((r: any) => ({ id: r.id, name: r.name, status: r.status, conclusion: r.conclusion, branch: r.head_branch, sha: r.head_sha.slice(0, 7), createdAt: r.created_at, url: r.html_url })),
        deployments: deps,
      };
    } catch (e: any) {
      return { repo, error: e.message };
    }
  }));
  return c.json({ status: 'configured', repos });
});

// ───────────── Sentry ─────────────
system.get('/errors', async (c) => {
  const local = await one<any>(`SELECT
    (SELECT count(*) FROM jobs WHERE status='failed')::int failed_jobs,
    (SELECT count(*) FROM email_outbox WHERE status='failed')::int failed_emails,
    (SELECT count(*) FROM payouts WHERE status='failed')::int failed_payouts,
    (SELECT count(*) FROM refunds WHERE status='failed')::int failed_refunds,
    (SELECT count(*) FROM orders WHERE payment_status='failed' AND updated_at > now() - interval '7 days')::int failed_payments_7d,
    (SELECT count(*) FROM stripe_events WHERE processed_at IS NULL AND received_at < now() - interval '10 minutes')::int stuck_webhooks`);
  const recent = await q(`SELECT 'job' source, kind AS name, left(last_error, 400) message, updated_at at FROM jobs WHERE status='failed'
                          UNION ALL SELECT 'email', template, left(error, 400), created_at FROM email_outbox WHERE status='failed'
                          UNION ALL SELECT 'payout', v.name, failure_reason, p.updated_at FROM payouts p JOIN vendor_profiles v ON v.id=p.vendor_id WHERE p.status='failed'
                          ORDER BY at DESC LIMIT 50`);
  if (!(env.SENTRY_AUTH_TOKEN && env.SENTRY_ORG)) return c.json({ status: 'not_configured', local, recent });
  const issues = await Promise.all(env.SENTRY_PROJECTS.map(async (proj) => {
    const res = await fetch(`https://sentry.io/api/0/projects/${env.SENTRY_ORG}/${proj}/issues/?statsPeriod=14d&query=is:unresolved&limit=25`, { headers: { authorization: `Bearer ${env.SENTRY_AUTH_TOKEN}` } });
    if (!res.ok) return { project: proj, error: `Sentry HTTP ${res.status}` };
    const rows: any[] = await res.json();
    return { project: proj, issues: rows.map((i) => ({ id: i.id, title: i.title, level: i.level, count: Number(i.count), users: i.userCount, firstSeen: i.firstSeen, lastSeen: i.lastSeen, release: i.firstRelease?.version ?? null, url: i.permalink, culprit: i.culprit })) };
  }));
  return c.json({ status: 'configured', local, recent, sentry: issues });
});
