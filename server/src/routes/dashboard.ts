import { Hono } from 'hono';
import { METRICS, resolveRange, pctChange, type Range } from '@roomsir-cc/shared';
import { one, q } from '../db';
import { badRequest } from '../lib/http';
import { perm } from '../lib/auth';

export const dashboard = new Hono();

export function rangeFrom(query: Record<string, string | undefined>): Range {
  try {
    return resolveRange(query.range, { from: query.from, to: query.to });
  } catch {
    throw badRequest('bad_range', 'Invalid date range.');
  }
}

/** Period metrics for [from, to). Definitions: packages/shared/src/metrics.ts. */
async function periodMetrics(from: Date, to: Date) {
  const p = [from, to];
  const r = await one<any>(
    `WITH paid AS (SELECT * FROM orders WHERE paid_at >= $1 AND paid_at < $2)
     SELECT
       (SELECT coalesce(sum(total - deposits),0) FROM paid)::bigint AS gbv,
       (SELECT count(*) FROM paid)::int AS bookings,
       (SELECT coalesce(sum(f.commission),0) FROM fulfillments f JOIN paid o ON o.id=f.order_id)::bigint AS platform_revenue,
       (SELECT coalesce(sum(round(r.rental_portion * f.commission_bps / 10000.0)),0) FROM refunds r JOIN fulfillments f ON f.id=r.fulfillment_id WHERE r.status='succeeded' AND r.created_at >= $1 AND r.created_at < $2)::bigint AS commission_refunded,
       (SELECT coalesce(sum(processing_fee),0) FROM payments WHERE status <> 'failed' AND created_at >= $1 AND created_at < $2)::bigint AS fees,
       (SELECT coalesce(sum(amount),0) FROM cc_expenses WHERE voided_at IS NULL AND incurred_on >= $1::date AND incurred_on < $2::date)::bigint
         + (SELECT coalesce(sum(spend),0) FROM cc_campaign_metrics m WHERE m.day >= $1::date AND m.day < $2::date
              AND NOT EXISTS (SELECT 1 FROM cc_expenses e WHERE e.campaign_id = m.campaign_id AND e.voided_at IS NULL))::bigint AS expenses,
       (SELECT coalesce(avg(days),0) FROM order_items oi JOIN paid o ON o.id=oi.order_id)::numeric AS avg_duration,
       (SELECT count(*) FROM fulfillments WHERE completed_at >= $1 AND completed_at < $2)::int AS completed_rentals,
       (SELECT count(*) FROM fulfillments WHERE cancelled_at >= $1 AND cancelled_at < $2)::int AS cancelled_rentals,
       (SELECT count(*) FROM users WHERE created_at >= $1 AND created_at < $2 AND deleted_at IS NULL)::int AS customers_new,
       (SELECT count(DISTINCT o.user_id) FROM paid o WHERE o.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM orders e WHERE e.user_id=o.user_id AND e.paid_at < o.paid_at))::int AS customers_returning,
       (SELECT coalesce(sum(amount),0) FROM refunds WHERE status='succeeded' AND created_at >= $1 AND created_at < $2)::bigint AS refunds,
       (SELECT count(DISTINCT anon_id) FROM cc_events WHERE platform='marketing' AND name='marketing_page_view' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2)::int AS website_visitors,
       (SELECT count(DISTINCT anon_id) FROM cc_events WHERE platform='marketing' AND name='marketplace_redirect' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2)::int AS website_clickers,
       (SELECT count(DISTINCT v) FROM (
           SELECT coalesce(user_id::text, anon_id) v FROM cc_events WHERE platform='marketplace' AND name='marketplace_session_started' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2
           UNION SELECT coalesce(user_id::text, anon_id) FROM analytics_events WHERE name='marketplace_visit' AND created_at >= $1 AND created_at < $2) s WHERE v IS NOT NULL)::int AS marketplace_visitors,
       (SELECT count(*) FROM cc_events WHERE occurred_at >= $1 AND occurred_at < $2)::int + (SELECT count(*) FROM analytics_events WHERE created_at >= $1 AND created_at < $2)::int AS analytics_event_count`,
    p,
  );
  const net = r.platform_revenue - r.commission_refunded - r.fees;
  return {
    gbv: r.gbv,
    platform_revenue: r.platform_revenue,
    net_platform_revenue: net,
    expenses: r.expenses,
    operating_profit: net - r.expenses,
    bookings: r.bookings,
    completed_rentals: r.completed_rentals,
    cancelled_rentals: r.cancelled_rentals,
    aov: r.bookings ? Math.round(r.gbv / r.bookings) : null,
    avg_duration: r.bookings ? Math.round(Number(r.avg_duration) * 10) / 10 : null,
    customers_new: r.customers_new,
    customers_returning: r.customers_returning,
    refunds: r.refunds,
    website_visitors: r.analytics_event_count ? r.website_visitors : null,
    marketplace_visitors: r.analytics_event_count ? r.marketplace_visitors : null,
    web_to_market_cr: r.website_visitors ? (r.website_clickers / r.website_visitors) * 100 : null,
    market_to_booking_cr: r.marketplace_visitors ? Math.min(100, (r.bookings / r.marketplace_visitors) * 100) : null,
  } as Record<string, number | null>;
}

async function snapshotMetrics() {
  const r = await one<any>(`SELECT
    (SELECT count(*) FROM fulfillments WHERE status IN ('delivered','active','awaiting_collection'))::int AS active_rentals,
    (SELECT count(*) FROM fulfillments WHERE status IN ('awaiting_vendor_confirmation','confirmed','preparing','out_for_delivery') AND start_date >= current_date)::int AS upcoming_rentals,
    (SELECT count(*) FROM users WHERE deleted_at IS NULL)::int AS customers_total,
    (SELECT count(*) FROM vendor_profiles WHERE status='approved')::int AS vendors_active,
    (SELECT count(*) FROM vendor_profiles WHERE status IN ('pending','under_review'))::int AS vendor_applications,
    (SELECT count(*) FROM hotels WHERE is_partner AND is_active)::int AS hotel_partners,
    (SELECT count(*) FROM products WHERE status='active')::int AS products_published,
    (SELECT coalesce(sum(amount),0) FROM payouts WHERE status IN ('pending','scheduled'))::bigint AS payouts_pending,
    (SELECT coalesce(sum(amount),0) FROM refunds WHERE status='pending')::bigint AS refunds_outstanding,
    (SELECT coalesce(sum(f.deposit - f.deposit_refunded),0) FROM fulfillments f JOIN orders o ON o.id=f.order_id WHERE o.paid_at IS NOT NULL AND f.status NOT IN ('completed','cancelled','pending_payment'))::bigint AS deposits_held,
    (SELECT count(*) FROM deliveries WHERE kind='delivery' AND status='scheduled' AND scheduled_date BETWEEN current_date AND current_date + 7)::int AS deliveries_upcoming,
    (SELECT count(*) FROM fulfillments WHERE end_date < current_date AND status IN ('delivered','active','awaiting_collection'))::int AS returns_overdue`);
  return r as Record<string, number>;
}

const SERIES_SQL: Record<string, string> = {
  gbv: `SELECT date_trunc($3, paid_at) t, sum(total - deposits)::bigint v FROM orders WHERE paid_at >= $1 AND paid_at < $2 GROUP BY 1`,
  bookings: `SELECT date_trunc($3, paid_at) t, count(*)::int v FROM orders WHERE paid_at >= $1 AND paid_at < $2 GROUP BY 1`,
  platform_revenue: `SELECT date_trunc($3, o.paid_at) t, sum(f.commission)::bigint v FROM fulfillments f JOIN orders o ON o.id=f.order_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1`,
  customers_new: `SELECT date_trunc($3, created_at) t, count(*)::int v FROM users WHERE created_at >= $1 AND created_at < $2 GROUP BY 1`,
  refunds: `SELECT date_trunc($3, created_at) t, sum(amount)::bigint v FROM refunds WHERE status='succeeded' AND created_at >= $1 AND created_at < $2 GROUP BY 1`,
  completed_rentals: `SELECT date_trunc($3, completed_at) t, count(*)::int v FROM fulfillments WHERE completed_at >= $1 AND completed_at < $2 GROUP BY 1`,
  cancelled_rentals: `SELECT date_trunc($3, cancelled_at) t, count(*)::int v FROM fulfillments WHERE cancelled_at >= $1 AND cancelled_at < $2 GROUP BY 1`,
  website_visitors: `SELECT date_trunc($3, occurred_at) t, count(DISTINCT anon_id)::int v FROM cc_events WHERE platform='marketing' AND name='marketing_page_view' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1`,
  expenses: `SELECT date_trunc($3, incurred_on::timestamptz) t, sum(amount)::bigint v FROM cc_expenses WHERE voided_at IS NULL AND incurred_on >= $1::date AND incurred_on < $2::date GROUP BY 1`,
};

/** Zero-filled time series. */
export async function series(sql: string, r: Range, extra: unknown[] = []) {
  const rows = await q<{ t: Date; v: number }>(
    `WITH s AS (${sql}) SELECT g.t, coalesce(s.v, 0) v FROM generate_series(date_trunc($3, $1::timestamptz), $2::timestamptz - interval '1 second', ('1 ' || $3)::interval) g(t) LEFT JOIN s ON s.t = g.t ORDER BY g.t`,
    [r.from, r.to, r.bucket, ...extra],
  );
  return rows.map((x) => ({ t: x.t, v: Number(x.v) }));
}

dashboard.get('/kpis', perm('dashboard.view'), async (c) => {
  const r = rangeFrom(c.req.query());
  const [cur, prev, snap] = await Promise.all([periodMetrics(r.from, r.to), r.prevFrom ? periodMetrics(r.prevFrom, r.prevTo!) : Promise.resolve(null), snapshotMetrics()]);
  const wanted = (c.req.query('series') ?? '').split(',').filter((k) => SERIES_SQL[k]);
  const seriesData: Record<string, { t: Date; v: number }[]> = {};
  await Promise.all(wanted.map(async (k) => (seriesData[k] = await series(SERIES_SQL[k], r))));
  const metrics = METRICS.map((m) => {
    const value = m.snapshot ? snap[m.key] ?? null : cur[m.key] ?? null;
    const previous = m.snapshot ? null : prev?.[m.key] ?? null;
    return { key: m.key, value, previous, change: m.snapshot ? null : pctChange(value, previous), series: seriesData[m.key] ?? null };
  });
  return c.json({ range: { from: r.from, to: r.to, prevFrom: r.prevFrom, prevTo: r.prevTo, bucket: r.bucket }, metrics, generatedAt: new Date() });
});

dashboard.get('/series/:metric', perm('dashboard.view'), async (c) => {
  const sql = SERIES_SQL[c.req.param('metric')];
  if (!sql) throw badRequest('unknown_metric', 'No time series for this metric.');
  const r = rangeFrom(c.req.query());
  const cur = await series(sql, r);
  const prev = r.prevFrom ? await series(sql, { ...r, from: r.prevFrom, to: r.prevTo! }) : null;
  return c.json({ series: cur, previous: prev, bucket: r.bucket });
});

/** Attention list: things that need someone today. Every item links to its source. */
dashboard.get('/attention', perm('dashboard.view'), async (c) => {
  const r = await one<any>(`SELECT
    (SELECT count(*) FROM vendor_profiles WHERE status IN ('pending','under_review'))::int vendor_applications,
    (SELECT count(*) FROM vendor_change_requests WHERE status='pending')::int change_requests,
    (SELECT count(*) FROM products WHERE status='pending_review')::int products_pending,
    (SELECT count(*) FROM reviews WHERE status='pending')::int reviews_pending,
    (SELECT count(*) FROM fulfillments WHERE status='awaiting_vendor_confirmation')::int awaiting_vendor,
    (SELECT count(*) FROM fulfillments WHERE end_date < current_date AND status IN ('delivered','active','awaiting_collection'))::int overdue_returns,
    (SELECT count(*) FROM deliveries WHERE scheduled_date < current_date AND status IN ('scheduled','in_progress'))::int late_legs,
    (SELECT count(*) FROM disputes WHERE status IN ('open','under_review'))::int open_disputes,
    (SELECT count(*) FROM support_tickets WHERE status IN ('open','pending'))::int open_tickets,
    (SELECT count(*) FROM cc_inquiries WHERE status='new')::int new_inquiries,
    (SELECT count(*) FROM rental_extensions WHERE status='requested')::int extension_requests,
    (SELECT count(*) FROM payouts WHERE status='failed')::int failed_payouts,
    (SELECT count(*) FROM refunds WHERE status IN ('pending','failed'))::int refunds_stuck,
    (SELECT count(*) FROM jobs WHERE status='failed')::int failed_jobs,
    (SELECT count(*) FROM stripe_events WHERE processed_at IS NULL AND received_at < now() - interval '10 minutes')::int unprocessed_webhooks,
    (SELECT count(*) FROM email_outbox WHERE status='failed')::int failed_emails,
    (SELECT count(*) FROM cc_privacy_requests WHERE status NOT IN ('completed','rejected') AND due_at < now() + interval '7 days')::int privacy_due`);
  return c.json({ attention: r });
});
