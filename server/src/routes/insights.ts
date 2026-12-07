import { Hono } from 'hono';
import { z } from 'zod';
import { one, q } from '../db';
import { body, notFound } from '../lib/http';
import { perm, requireAdmin } from '../lib/auth';

/**
 * Rule-based insights. Every insight states the rule that fired and the numbers
 * behind it, so nobody has to trust a black box. Rules only fire with enough
 * data (minimum sample sizes) to avoid alarming on noise.
 */
export const insights = new Hono();

type Insight = { key: string; severity: 'info' | 'warning' | 'critical' | 'positive'; title: string; detail: string; rule: string; data: Record<string, unknown>; link?: string };

const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);

insights.get('/', perm('dashboard.view'), async (c) => {
  const out: Insight[] = [];
  const w = await one<any>(`SELECT
    (SELECT count(*) FROM orders WHERE paid_at >= now() - interval '7 days')::int b_now,
    (SELECT count(*) FROM orders WHERE paid_at >= now() - interval '14 days' AND paid_at < now() - interval '7 days')::int b_prev,
    (SELECT count(*) FROM fulfillments WHERE cancelled_at >= now() - interval '7 days')::int c_now,
    (SELECT count(*) FROM fulfillments WHERE cancelled_at >= now() - interval '14 days' AND cancelled_at < now() - interval '7 days')::int c_prev,
    (SELECT count(*) FROM fulfillments WHERE created_at >= now() - interval '7 days')::int f_now,
    (SELECT count(*) FROM vendor_profiles WHERE status IN ('pending','under_review') AND created_at < now() - interval '3 days')::int stale_apps,
    (SELECT count(*) FROM fulfillments WHERE end_date < current_date - 1 AND status IN ('delivered','active','awaiting_collection'))::int overdue,
    (SELECT count(*) FROM fulfillments WHERE status='awaiting_vendor_confirmation' AND created_at < now() - interval '24 hours')::int slow_confirm,
    (SELECT count(*) FROM jobs WHERE status='failed' AND updated_at >= now() - interval '24 hours')::int failed_jobs,
    (SELECT count(*) FROM payouts WHERE status='failed')::int failed_payouts,
    (SELECT count(*) FROM cc_events WHERE platform='marketplace' AND name='checkout_started' AND occurred_at >= now() - interval '7 days' AND NOT is_internal)::int checkouts,
    (SELECT count(*) FROM cc_inquiries WHERE status='new' AND created_at < now() - interval '2 days')::int old_inquiries`);

  const bChange = pct(w.b_now, w.b_prev);
  if (w.b_prev >= 10 && bChange !== null && Math.abs(bChange) >= 25)
    out.push({ key: 'bookings_trend', severity: bChange < 0 ? 'warning' : 'positive', title: `Bookings ${bChange < 0 ? 'down' : 'up'} ${Math.abs(bChange)}% week over week`,
      detail: `${w.b_now} paid orders in the last 7 days against ${w.b_prev} the 7 days before.`, rule: 'Fires when the previous week has at least 10 bookings and the change is 25% or more.', data: { last7: w.b_now, prev7: w.b_prev, change: bChange }, link: '/orders' });

  if (w.f_now >= 10 && w.c_now / Math.max(w.f_now, 1) >= 0.15)
    out.push({ key: 'cancellations', severity: 'warning', title: 'Cancellation rate is high this week', detail: `${w.c_now} rentals cancelled against ${w.f_now} created in the last 7 days (previous week: ${w.c_prev} cancelled).`,
      rule: 'Fires when at least 10 rentals were created in 7 days and cancellations reach 15% of them.', data: { cancelled: w.c_now, created: w.f_now, prevCancelled: w.c_prev }, link: '/rentals?status=cancelled' });

  if (w.stale_apps > 0)
    out.push({ key: 'vendor_backlog', severity: w.stale_apps >= 5 ? 'warning' : 'info', title: `${w.stale_apps} vendor application${w.stale_apps === 1 ? '' : 's'} waiting over 3 days`, detail: 'Slow approvals lose supply. Review the oldest first.',
      rule: 'Vendor profiles pending or under review for more than 3 days.', data: { count: w.stale_apps }, link: '/vendors/applications' });

  if (w.overdue > 0)
    out.push({ key: 'overdue_returns', severity: 'critical', title: `${w.overdue} rental${w.overdue === 1 ? ' is' : 's are'} overdue for return`, detail: 'The rental end date has passed by more than a day and the item has not been collected.',
      rule: 'end_date before yesterday and status delivered, active or awaiting collection.', data: { count: w.overdue }, link: '/rentals?overdue=1' });

  if (w.slow_confirm > 0)
    out.push({ key: 'slow_vendor_confirmation', severity: 'warning', title: `${w.slow_confirm} rental${w.slow_confirm === 1 ? '' : 's'} unconfirmed by the vendor after 24 hours`, detail: 'Customers are waiting for confirmation. Contact the vendors or reassign.',
      rule: 'Status awaiting_vendor_confirmation for more than 24 hours.', data: { count: w.slow_confirm }, link: '/rentals?status=awaiting_vendor_confirmation' });

  if (w.failed_jobs > 0)
    out.push({ key: 'failed_jobs', severity: w.failed_jobs >= 10 ? 'critical' : 'warning', title: `${w.failed_jobs} background job${w.failed_jobs === 1 ? '' : 's'} failed in 24 hours`, detail: 'Failed jobs can mean missed emails, payouts or status updates.',
      rule: 'Jobs with status failed updated in the last 24 hours.', data: { count: w.failed_jobs }, link: '/system/workflows' });

  if (w.failed_payouts > 0)
    out.push({ key: 'failed_payouts', severity: 'critical', title: `${w.failed_payouts} vendor payout${w.failed_payouts === 1 ? '' : 's'} failed`, detail: 'Vendors have not been paid. Check their Stripe account status.',
      rule: 'Payouts with status failed.', data: { count: w.failed_payouts }, link: '/finance/payouts?status=failed' });

  if (w.checkouts >= 30 && w.b_now / w.checkouts < 0.3)
    out.push({ key: 'checkout_dropoff', severity: 'warning', title: 'Many checkouts are not completing', detail: `${w.checkouts} checkouts started in 7 days but only ${w.b_now} paid orders (${Math.round((w.b_now / w.checkouts) * 100)}%).`,
      rule: 'At least 30 tracked checkout starts in 7 days and completion below 30%. Depends on consented tracking, so treat as directional.', data: { checkouts: w.checkouts, paid: w.b_now }, link: '/analytics/marketplace' });

  if (w.old_inquiries > 0)
    out.push({ key: 'inquiries', severity: 'info', title: `${w.old_inquiries} inquir${w.old_inquiries === 1 ? 'y has' : 'ies have'} had no reply for 2+ days`, detail: 'Partnership and support inquiries waiting in the inbox.',
      rule: 'Inquiries in status new created more than 2 days ago.', data: { count: w.old_inquiries }, link: '/inquiries' });

  // Products with real interest but no bookings (needs view tracking).
  const leaky = await q<any>(`SELECT p.id, p.name AS title, count(*)::int views FROM cc_events e JOIN products p ON p.id::text = e.entity_id
      WHERE e.name='product_view' AND e.occurred_at >= now() - interval '30 days' AND NOT e.is_internal
        AND NOT EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=p.id AND o.paid_at >= now() - interval '30 days')
      GROUP BY p.id, p.name HAVING count(*) >= 50 ORDER BY 3 DESC LIMIT 5`).catch(() => []);
  if (leaky.length)
    out.push({ key: 'viewed_not_booked', severity: 'info', title: `${leaky.length} popular product${leaky.length === 1 ? '' : 's'} with no bookings in 30 days`, detail: leaky.map((p) => `${p.title} (${p.views} views)`).join(', '),
      rule: 'At least 50 tracked views in 30 days and no paid order containing the product.', data: { products: leaky }, link: '/analytics/products' });

  const order = { critical: 0, warning: 1, info: 2, positive: 3 } as const;
  out.sort((a, b) => order[a.severity] - order[b.severity]);
  return c.json({ insights: out, generatedAt: new Date() });
});

/** Saved report views (filters, columns, range) per administrator. */
export const reports = new Hono();
reports.get('/', perm('dashboard.view'), async (c) => {
  const a = requireAdmin(c);
  return c.json({ reports: await q(`SELECT id, name, report, config, created_at FROM cc_saved_reports WHERE admin_id=$1 ORDER BY created_at DESC`, [a.id]) });
});
reports.post('/', perm('dashboard.view'), async (c) => {
  const a = requireAdmin(c);
  const i = await body(c, z.object({ name: z.string().trim().min(2).max(80), report: z.string().regex(/^[a-z0-9_/.-]{2,80}$/), config: z.record(z.unknown()).refine((v) => JSON.stringify(v).length < 8000, 'Too large') }));
  const r = await one(`INSERT INTO cc_saved_reports(admin_id, name, report, config) VALUES ($1,$2,$3,$4) RETURNING id, name, report, config, created_at`, [a.id, i.name, i.report, JSON.stringify(i.config)]);
  return c.json({ report: r });
});
reports.delete('/:id', perm('dashboard.view'), async (c) => {
  const a = requireAdmin(c);
  const r = await q(`DELETE FROM cc_saved_reports WHERE id=$1 AND admin_id=$2 RETURNING id`, [c.req.param('id'), a.id]);
  if (!r.length) throw notFound('Report');
  return c.json({ ok: true });
});
