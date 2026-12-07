import { Hono } from 'hono';
import { z } from 'zod';
import { one, q } from '../db';
import { body, badRequest, notFound, toCsv, conflict } from '../lib/http';
import { perm, requirePerm } from '../lib/auth';
import { audit } from '../lib/audit';
import { rangeFrom, series } from './dashboard';
import { marketplaceAdmin, bridgeConfigured } from '../services/bridge';
import { stripeGet, stripeStatus } from '../services/stripe';

export const finance = new Hono();

/**
 * Financial overview. Every figure says what it is:
 *  - cash in: customer payments received (incl. deposits held)
 *  - revenue: Roomsir commission (accrual, at payment time)
 *  - liabilities: vendor earnings not yet paid out, deposits held, pending refunds
 */
finance.get('/overview', perm('finance.view'), async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const s = await one<any>(
    `WITH paid AS (SELECT * FROM orders WHERE paid_at >= $1 AND paid_at < $2), f AS (SELECT f.* FROM fulfillments f JOIN paid o ON o.id=f.order_id)
     SELECT (SELECT coalesce(sum(total),0) FROM paid)::bigint customer_payments,
            (SELECT coalesce(sum(total - deposits),0) FROM paid)::bigint gbv,
            (SELECT coalesce(sum(rental_subtotal),0) FROM paid)::bigint rental_gross,
            (SELECT coalesce(sum(quantity_discounts + promo_discount),0) FROM paid)::bigint discounts,
            (SELECT coalesce(sum(promo_discount),0) FROM paid)::bigint promo_discounts,
            (SELECT coalesce(sum(delivery_fees),0) FROM paid)::bigint delivery_fees,
            (SELECT coalesce(sum(tax),0) FROM paid)::bigint taxes,
            (SELECT coalesce(sum(deposits),0) FROM paid)::bigint deposits_collected,
            (SELECT coalesce(sum(commission),0) FROM f)::bigint commission,
            (SELECT coalesce(sum(vendor_earnings),0) FROM f)::bigint vendor_earnings,
            (SELECT coalesce(sum(processing_fee),0) FROM payments WHERE status <> 'failed' AND created_at >= $1 AND created_at < $2)::bigint processing_fees,
            (SELECT count(*) FROM payments WHERE processing_fee IS NULL AND status <> 'failed' AND created_at >= $1 AND created_at < $2)::int payments_without_fee,
            (SELECT coalesce(sum(amount),0) FROM refunds WHERE status='succeeded' AND created_at >= $1 AND created_at < $2)::bigint refunds,
            (SELECT coalesce(sum(deposit_portion),0) FROM refunds WHERE status='succeeded' AND created_at >= $1 AND created_at < $2)::bigint deposit_refunds,
            (SELECT coalesce(sum(round(r.rental_portion * f.commission_bps / 10000.0)),0) FROM refunds r JOIN fulfillments f ON f.id=r.fulfillment_id WHERE r.status='succeeded' AND r.created_at >= $1 AND r.created_at < $2)::bigint commission_reversed,
            (SELECT coalesce(sum(amount),0) FROM payouts WHERE status='paid' AND paid_at >= $1 AND paid_at < $2)::bigint payouts_paid,
            (SELECT coalesce(sum(amount),0) FROM payouts WHERE status IN ('pending','scheduled'))::bigint payouts_outstanding,
            (SELECT coalesce(sum(amount),0) FROM payouts WHERE status='failed')::bigint payouts_failed,
            (SELECT coalesce(sum(amount),0) FROM refunds WHERE status='pending')::bigint refunds_pending,
            (SELECT coalesce(sum(f2.deposit - f2.deposit_refunded),0) FROM fulfillments f2 JOIN orders o2 ON o2.id=f2.order_id WHERE o2.paid_at IS NOT NULL AND f2.status NOT IN ('completed','cancelled','pending_payment'))::bigint deposits_held,
            (SELECT coalesce(sum(amount),0) FROM cc_expenses WHERE voided_at IS NULL AND incurred_on >= $1::date AND incurred_on < $2::date)::bigint expenses,
            (SELECT count(*) FROM disputes WHERE kind='billing' AND created_at >= $1 AND created_at < $2)::int billing_disputes,
            (SELECT count(*) FROM orders WHERE paid_at >= $1 AND paid_at < $2 AND payment_provider='dev')::int dev_payments`,
    p,
  );
  const net = s.commission - s.commission_reversed - s.processing_fees;
  const [revenueTrend, gbvTrend, expenseTrend, byCategory] = await Promise.all([
    series(`SELECT date_trunc($3, o.paid_at) t, sum(f.commission)::bigint v FROM fulfillments f JOIN orders o ON o.id=f.order_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1`, r),
    series(`SELECT date_trunc($3, paid_at) t, sum(total - deposits)::bigint v FROM orders WHERE paid_at >= $1 AND paid_at < $2 GROUP BY 1`, r),
    series(`SELECT date_trunc($3, incurred_on::timestamptz) t, sum(amount)::bigint v FROM cc_expenses WHERE voided_at IS NULL AND incurred_on >= $1::date AND incurred_on < $2::date GROUP BY 1`, r),
    q(`SELECT category, sum(amount)::bigint amount FROM cc_expenses WHERE voided_at IS NULL AND incurred_on >= $1::date AND incurred_on < $2::date GROUP BY 1 ORDER BY 2 DESC`, p),
  ]);
  return c.json({
    summary: { ...s, net_platform_revenue: net, operating_profit: net - s.expenses },
    trends: { revenue: revenueTrend, gbv: gbvTrend, expenses: expenseTrend },
    expensesByCategory: byCategory,
    notes: [
      'Revenue is recognised when the order is paid (management view). It is not an accounting statement.',
      'Customer payments include refundable deposits, which are a liability and never revenue.',
      s.payments_without_fee ? `${s.payments_without_fee} payments have no recorded Stripe fee, so net revenue may be overstated.` : null,
      s.dev_payments ? `${s.dev_payments} orders in this period were paid with the development payment simulator.` : null,
    ].filter(Boolean),
    stripe: stripeStatus(),
  });
});

/** Read-only Stripe view: balances, payouts, disputes, connected accounts. */
finance.get('/stripe', perm('finance.view'), async (c) => {
  const st = stripeStatus();
  if (st.status !== 'configured') return c.json({ status: st });
  const [balance, payouts, disputes, accounts, events] = await Promise.all([
    stripeGet('/v1/balance').catch((e) => ({ error: e.message })),
    stripeGet('/v1/payouts', { limit: '20' }).catch((e) => ({ error: e.message })),
    stripeGet('/v1/disputes', { limit: '20' }).catch((e) => ({ error: e.message })),
    stripeGet('/v1/accounts', { limit: '50' }).catch((e) => ({ error: e.message })),
    stripeGet('/v1/events', { limit: '20' }).catch((e) => ({ error: e.message })),
  ]);
  return c.json({ status: st, balance, payouts, disputes, accounts, events });
});

/** Commission calculator mirrors the marketplace's fulfilment maths (see roomsir-app docs/payments.md). */
finance.post('/commission/calculate', perm('finance.view'), async (c) => {
  const i = await body(c, z.object({ rentalNet: z.number().int().min(0), deliveryFee: z.number().int().min(0).default(0), promoShare: z.number().int().min(0).default(0), rateBps: z.number().int().min(0).max(10000) }));
  const base = Math.max(0, i.rentalNet - i.promoShare);
  const commission = Math.round((base * i.rateBps) / 10000);
  return c.json({ base, commission, vendorEarnings: i.rentalNet + i.deliveryFee - i.promoShare - commission, rateBps: i.rateBps, note: 'Commission is taken on the discounted rental amount; delivery fees go to the vendor. Deposits are excluded.' });
});

finance.get('/commission/rates', perm('finance.view'), async (c) => {
  const rows = await q(`SELECT v.id, v.name, v.commission_bps, v.status,
      (SELECT json_agg(json_build_object('rate', rate_bps, 'from', first, 'to', last, 'n', n) ORDER BY first) FROM (SELECT cm.rate_bps, min(cm.created_at) first, max(cm.created_at) last, count(*)::int n FROM commissions cm WHERE cm.vendor_id=v.id GROUP BY 1) h) history
     FROM vendor_profiles v WHERE v.status IN ('approved','suspended','under_review','pending') ORDER BY v.name`);
  const def = await one<any>(`SELECT value FROM cc_settings WHERE key='commission.default_bps'`);
  return c.json({ vendors: rows, defaultBps: def?.value ?? null, note: 'Completed transactions keep the rate snapshotted in their commission record; changing a rate only affects new orders.' });
});

/** Refund through the marketplace API (Stripe refund, ledger updates, notifications). */
finance.post('/orders/:id/refund', async (c) => {
  const a = requirePerm(c, 'finance.refund');
  const i = await body(c, z.object({
    amount: z.number().int().min(1), depositPortion: z.number().int().min(0).default(0), fulfillmentId: z.string().uuid().optional(),
    reason: z.string().trim().min(5).max(500), idempotencyKey: z.string().min(8).max(100), confirm: z.literal(true),
  }));
  const o = await one<any>('SELECT id, number, total, amount_refunded, payment_status FROM orders WHERE id = $1', [c.req.param('id')]);
  if (!o) throw notFound('Order');
  if (!['paid', 'partially_refunded'].includes(o.payment_status)) throw conflict('not_refundable', 'Only paid orders can be refunded.');
  if (i.amount > o.total - o.amount_refunded) throw badRequest('too_much', 'The refund exceeds what is left to refund on this order.');
  // Large refunds need an owner/super admin (four-eyes for high value is a policy setting).
  const limit = await one<any>(`SELECT value FROM cc_settings WHERE key='finance.refund_limit_without_owner'`);
  if (limit?.value != null && i.amount > Number(limit.value) && !['owner', 'super_admin'].includes(a.role))
    throw badRequest('needs_owner', `Refunds above ${(Number(limit.value) / 100).toFixed(2)} need an owner or super administrator.`);
  const res = await marketplaceAdmin('POST', `/orders/${o.id}/refunds`, { amount: i.amount, depositPortion: i.depositPortion, fulfillmentId: i.fulfillmentId, reason: `${i.reason} [CC:${a.email}]`, idempotencyKey: `cc-${i.idempotencyKey}` });
  await audit(c, 'finance.refund', 'orders', o.id, { after: { amount: i.amount, depositPortion: i.depositPortion, fulfillmentId: i.fulfillmentId, result: res?.refund ?? null }, reason: i.reason });
  return c.json(res);
});

// ── expenses ──
const expenseInput = z.object({
  category: z.enum(['hosting', 'database', 'software', 'marketing', 'payment_processing', 'customer_support', 'operations', 'other']),
  description: z.string().trim().min(2).max(300),
  supplier: z.string().trim().max(120).optional(),
  amount: z.number().int().positive().max(1e11),
  currency: z.string().length(3).default('EUR'),
  incurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campaignId: z.string().uuid().nullish(),
  isRecurring: z.boolean().default(false),
});
finance.post('/expenses', async (c) => {
  const a = requirePerm(c, 'finance.expenses');
  const i = await body(c, expenseInput);
  const e = await one(`INSERT INTO cc_expenses(category, description, supplier, amount, currency, incurred_on, campaign_id, is_recurring, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [i.category, i.description, i.supplier ?? null, i.amount, i.currency.toUpperCase(), i.incurredOn, i.campaignId ?? null, i.isRecurring, a.id]);
  await audit(c, 'finance.expense_recorded', 'cc_expenses', (e as any).id, { after: e });
  return c.json({ expense: e });
});
/** Expenses are never deleted: they are voided with a reason. */
finance.post('/expenses/:id/void', async (c) => {
  requirePerm(c, 'finance.expenses');
  const { reason } = await body(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const e = await one(`UPDATE cc_expenses SET voided_at = now(), void_reason = $2 WHERE id = $1 AND voided_at IS NULL RETURNING *`, [c.req.param('id'), reason]);
  if (!e) throw notFound('Expense');
  await audit(c, 'finance.expense_voided', 'cc_expenses', c.req.param('id'), { reason });
  return c.json({ ok: true });
});

/** Ledger-style export for external accounting (one line per money movement). */
finance.get('/export/ledger', async (c) => {
  requirePerm(c, 'finance.view', 'reports.export');
  const r = rangeFrom(c.req.query());
  const rows = await q(
    `SELECT * FROM (
       SELECT o.paid_at::date date, 'customer_payment' type, o.number reference, o.total amount, o.currency, 'Order total incl. deposits' memo FROM orders o WHERE o.paid_at >= $1 AND o.paid_at < $2
       UNION ALL SELECT o.paid_at::date, 'deposit_liability', o.number, o.deposits, o.currency, 'Refundable deposits held' FROM orders o WHERE o.paid_at >= $1 AND o.paid_at < $2 AND o.deposits > 0
       UNION ALL SELECT o.paid_at::date, 'platform_commission', o.number || '/' || v.slug, f.commission, o.currency, 'Commission ' || f.commission_bps / 100.0 || '%' FROM fulfillments f JOIN orders o ON o.id=f.order_id JOIN vendor_profiles v ON v.id=f.vendor_id WHERE o.paid_at >= $1 AND o.paid_at < $2
       UNION ALL SELECT o.paid_at::date, 'vendor_payable', o.number || '/' || v.slug, f.vendor_earnings, o.currency, 'Owed to vendor' FROM fulfillments f JOIN orders o ON o.id=f.order_id JOIN vendor_profiles v ON v.id=f.vendor_id WHERE o.paid_at >= $1 AND o.paid_at < $2
       UNION ALL SELECT o.paid_at::date, 'tax', o.number, o.tax, o.currency, 'Tax included in prices' FROM orders o WHERE o.paid_at >= $1 AND o.paid_at < $2 AND o.tax > 0
       UNION ALL SELECT r.created_at::date, 'refund', o.number, -r.amount, o.currency, r.reason FROM refunds r JOIN orders o ON o.id=r.order_id WHERE r.status='succeeded' AND r.created_at >= $1 AND r.created_at < $2
       UNION ALL SELECT p.paid_at::date, 'vendor_payout', v.slug, -p.amount, p.currency, coalesce(p.stripe_transfer_id, 'payout') FROM payouts p JOIN vendor_profiles v ON v.id=p.vendor_id WHERE p.status='paid' AND p.paid_at >= $1 AND p.paid_at < $2
       UNION ALL SELECT pm.created_at::date, 'processing_fee', o.number, -pm.processing_fee, pm.currency, 'Stripe fee' FROM payments pm JOIN orders o ON o.id=pm.order_id WHERE pm.processing_fee IS NOT NULL AND pm.created_at >= $1 AND pm.created_at < $2
       UNION ALL SELECT e.incurred_on, 'expense:' || e.category, coalesce(e.supplier, ''), -e.amount, e.currency, e.description FROM cc_expenses e WHERE e.voided_at IS NULL AND e.incurred_on >= $1::date AND e.incurred_on < $2::date
     ) x ORDER BY date, type`,
    [r.from, r.to],
  );
  await audit(c, 'data.exported', 'finance', 'ledger', { after: { rows: rows.length, from: r.from, to: r.to } });
  const csv = toCsv(rows.map((x: any) => ({ ...x, amount: (x.amount / 100).toFixed(2) })));
  return new Response('﻿' + csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="roomsir-ledger-${r.from.toISOString().slice(0, 10)}.csv"`, 'cache-control': 'no-store' } });
});

finance.get('/bridge', perm('finance.view'), (c) => c.json({ configured: bridgeConfigured() }));
