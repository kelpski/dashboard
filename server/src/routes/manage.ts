import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { ADMIN_TRANSITIONS } from '@roomsir-cc/shared';
import { one, q, tx } from '../db';
import { body, notFound, badRequest, conflict } from '../lib/http';
import { requirePerm, hasPerm } from '../lib/auth';
import { audit } from '../lib/audit';
import { marketplaceAdmin } from '../services/bridge';
import { mask } from './resources';

/**
 * Operational actions. Two kinds:
 *  - Side-effect-free data changes (catalogue, flags on records, assignments,
 *    notes) are applied here in a transaction with a before/after audit entry.
 *  - Actions with business side effects (vendor approval, rental status,
 *    refunds) are executed by the marketplace API through the bridge so its
 *    notifications, Stripe calls and status machine stay the single source.
 */
export const manage = new Hono();

const reason = z.string().trim().min(3, 'Give a short reason.').max(1000);

async function update(c: Context, table: string, id: string, sets: Record<string, unknown>, action: string, why?: string | null) {
  const cols = Object.entries(sets).filter(([, v]) => v !== undefined);
  if (!cols.length) throw badRequest('nothing_to_change', 'Nothing to change.');
  return tx(async (db) => {
    const before = await one<any>(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id], db);
    if (!before) throw notFound();
    const after = await one<any>(`UPDATE ${table} SET ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...cols.map(([, v]) => v)], db);
    const pick = (r: any) => Object.fromEntries(cols.map(([k]) => [k, r[k]]));
    await audit(c, action, table, id, { before: pick(before), after: pick(after), reason: why ?? null, db });
    return after;
  });
}

// ───────────── vendors ─────────────
manage.post('/vendors/:id/decision', async (c) => {
  requirePerm(c, 'vendors.manage');
  const i = await body(c, z.object({ status: z.enum(['under_review', 'approved', 'rejected', 'suspended']), note: z.string().trim().max(2000).optional(), reason: reason.optional() }));
  if (['rejected', 'suspended'].includes(i.status) && !i.reason) throw badRequest('reason_required', 'A reason is required to reject or suspend a vendor.');
  const before = await one<any>('SELECT status FROM vendor_profiles WHERE id = $1', [c.req.param('id')]);
  if (!before) throw notFound('Vendor');
  const res = await marketplaceAdmin('POST', `/vendors/${c.req.param('id')}/decision`, { status: i.status, note: i.note });
  await audit(c, `vendor.${i.status}`, 'vendor_profiles', c.req.param('id'), { before, after: { status: i.status, note: i.note }, reason: i.reason });
  return c.json(res);
});

manage.post('/vendors/:id/commission', async (c) => {
  requirePerm(c, 'vendors.manage');
  const i = await body(c, z.object({ commissionBps: z.number().int().min(0).max(5000), reason }));
  const v = await update(c, 'vendor_profiles', c.req.param('id'), { commission_bps: i.commissionBps }, 'vendor.commission_changed', i.reason);
  return c.json({ vendor: { id: v.id, commissionBps: v.commission_bps }, note: 'Applies to new orders only. Existing orders keep their snapshotted rate.' });
});

manage.post('/vendor-change-requests/:id/decision', async (c) => {
  requirePerm(c, 'vendors.manage');
  const i = await body(c, z.object({ approve: z.boolean(), note: z.string().max(1000).optional() }));
  const res = await marketplaceAdmin('POST', `/vendor-change-requests/${c.req.param('id')}/decision`, i);
  await audit(c, i.approve ? 'vendor.change_approved' : 'vendor.change_rejected', 'vendor_change_requests', c.req.param('id'), { after: i });
  return c.json(res);
});

manage.get('/vendors/:id', async (c) => {
  requirePerm(c, 'vendors.view');
  const id = c.req.param('id');
  const v = await one<any>(`SELECT v.*, (SELECT json_agg(a.name) FROM vendor_service_areas x JOIN service_areas a ON a.id=x.service_area_id WHERE x.vendor_id=v.id) areas,
      (SELECT json_agg(cat.name) FROM vendor_categories x JOIN categories cat ON cat.id=x.category_id WHERE x.vendor_id=v.id) categories FROM vendor_profiles v WHERE v.id = $1`, [id]);
  if (!v) throw notFound('Vendor');
  const [members, docs, changes, perf, monthly, products, notes, history] = await Promise.all([
    q(`SELECT u.full_name, u.email, m.role, m.created_at FROM vendor_members m JOIN users u ON u.id=m.user_id WHERE m.vendor_id=$1 ORDER BY m.role`, [id]),
    q(`SELECT f.id, f.mime, f.size_bytes, f.created_at FROM vendor_documents d JOIN files f ON f.id=d.file_id WHERE d.vendor_id=$1`, [id]),
    q(`SELECT id, changes, status, review_note, created_at, reviewed_at FROM vendor_change_requests WHERE vendor_id=$1 ORDER BY created_at DESC`, [id]),
    one(`SELECT count(*) FILTER (WHERE o.paid_at IS NOT NULL)::int orders, count(*) FILTER (WHERE f.status='completed')::int completed, count(*) FILTER (WHERE f.status='cancelled')::int cancelled,
           count(*) FILTER (WHERE f.status IN ('delivered','active','awaiting_collection'))::int active,
           round(avg(extract(epoch FROM f.confirmed_at - o.paid_at)/3600) FILTER (WHERE f.confirmed_at IS NOT NULL)::numeric, 1) hours_to_confirm,
           count(*) FILTER (WHERE f.delivered_at IS NOT NULL AND f.delivered_at::date <= f.start_date)::int on_time, count(*) FILTER (WHERE f.delivered_at IS NOT NULL)::int delivered,
           coalesce(sum(f.rental_net + f.delivery_fee - f.promo_share) FILTER (WHERE o.paid_at IS NOT NULL AND f.status <> 'cancelled'),0)::bigint gross,
           coalesce(sum(f.commission) FILTER (WHERE o.paid_at IS NOT NULL AND f.status <> 'cancelled'),0)::bigint commission,
           coalesce(sum(f.vendor_earnings) FILTER (WHERE o.paid_at IS NOT NULL AND f.status <> 'cancelled'),0)::bigint earnings,
           (SELECT coalesce(sum(amount),0) FROM payouts WHERE vendor_id=$1 AND status IN ('pending','scheduled'))::bigint payouts_due,
           (SELECT coalesce(sum(amount),0) FROM payouts WHERE vendor_id=$1 AND status='paid')::bigint payouts_paid,
           (SELECT count(*) FROM disputes d JOIN fulfillments f2 ON f2.id=d.fulfillment_id WHERE f2.vendor_id=$1)::int disputes,
           (SELECT round(avg(rating)::numeric,2) FROM reviews WHERE vendor_id=$1 AND status='approved') rating
         FROM fulfillments f JOIN orders o ON o.id=f.order_id WHERE f.vendor_id=$1`, [id]),
    q(`SELECT date_trunc('month', o.paid_at) AS month, sum(f.rental_net + f.delivery_fee - f.promo_share)::bigint gross, sum(f.commission)::bigint commission FROM fulfillments f JOIN orders o ON o.id=f.order_id
        WHERE f.vendor_id=$1 AND o.paid_at IS NOT NULL AND f.status <> 'cancelled' GROUP BY 1 ORDER BY 1`, [id]),
    q(`SELECT id, name, status, daily_price, total_quantity, rating_avg FROM products WHERE vendor_id=$1 ORDER BY status, name`, [id]),
    q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='vendor_profiles' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [id]),
    hasPerm(c, 'audit.view') ? q(`SELECT created_at, admin_email, action, reason, before, after FROM cc_audit_log WHERE entity='vendor_profiles' AND entity_id=$1 ORDER BY created_at DESC LIMIT 50`, [id]) : Promise.resolve([]),
  ]);
  const pii = hasPerm(c, 'customers.pii');
  if (!pii) {
    for (const m of members as any[]) m.email = mask(m.email, 'email');
    v.contact_phone = mask(v.contact_phone, 'phone');
  }
  return c.json({ vendor: v, members, documents: docs, changeRequests: changes, performance: perf, monthly, products, notes, history });
});

// ───────────── catalogue ─────────────
manage.post('/products/:id/moderate', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, z.object({ status: z.enum(['active', 'rejected', 'paused', 'archived']).optional(), featured: z.boolean().optional(), reason: reason.optional() }));
  if (i.status && i.status !== 'active' && !i.reason) throw badRequest('reason_required', 'Give a reason for the vendor.');
  const p = await update(c, 'products', c.req.param('id'), {
    status: i.status,
    is_featured: i.featured,
  }, i.status ? `product.${i.status}` : 'product.featured', i.reason);
  if (i.status === 'active' && !p.published_at) await q('UPDATE products SET published_at = now() WHERE id = $1 AND published_at IS NULL', [p.id]);
  return c.json({ product: { id: p.id, status: p.status, featured: p.is_featured } });
});

manage.post('/products/bulk', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, z.object({ ids: z.array(z.string().uuid()).min(1).max(200), action: z.enum(['pause', 'activate', 'feature', 'unfeature', 'archive']), reason }));
  const sets: Record<string, string> = { pause: `status = 'paused'`, activate: `status = 'active', published_at = coalesce(published_at, now())`, feature: 'is_featured = true', unfeature: 'is_featured = false', archive: `status = 'archived'` };
  const guard: Record<string, string> = { pause: `status = 'active'`, activate: `status IN ('paused','pending_review')`, feature: 'true', unfeature: 'true', archive: `status <> 'archived'` };
  const rows = await tx(async (db) => {
    const r = await q<{ id: string }>(`UPDATE products SET ${sets[i.action]} WHERE id = ANY($1) AND ${guard[i.action]} RETURNING id`, [i.ids], db);
    await audit(c, `product.bulk_${i.action}`, 'products', null, { after: { ids: r.map((x) => x.id) }, reason: i.reason, db });
    return r;
  });
  return c.json({ changed: rows.length, skipped: i.ids.length - rows.length });
});

manage.get('/products/:id', async (c) => {
  requirePerm(c, 'catalog.view');
  const id = c.req.param('id');
  const p = await one<any>(`SELECT p.*, v.name vendor_name FROM products p JOIN vendor_profiles v ON v.id=p.vendor_id WHERE p.id=$1`, [id]);
  if (!p) throw notFound('Product');
  delete p.search;
  const [images, cats, areas, hotels, reviews, reservations, blocks, sales, notes, history] = await Promise.all([
    q(`SELECT url, alt FROM product_images WHERE product_id=$1 ORDER BY sort_order`, [id]),
    q(`SELECT cat.id, cat.name FROM product_categories x JOIN categories cat ON cat.id=x.category_id WHERE x.product_id=$1`, [id]),
    q(`SELECT a.name FROM product_service_areas x JOIN service_areas a ON a.id=x.service_area_id WHERE x.product_id=$1`, [id]),
    q(`SELECT h.name FROM product_hotels x JOIN hotels h ON h.id=x.hotel_id WHERE x.product_id=$1`, [id]),
    q(`SELECT rating, title, body, status, author_name, created_at FROM reviews WHERE product_id=$1 ORDER BY created_at DESC LIMIT 20`, [id]),
    q(`SELECT r.status, r.quantity, r.start_date, r.end_date, o.number FROM inventory_reservations r LEFT JOIN orders o ON o.id=r.order_id WHERE r.product_id=$1 AND r.status IN ('hold','confirmed') AND r.end_date >= current_date ORDER BY r.start_date`, [id]),
    q(`SELECT reason, quantity, start_date, end_date, note FROM inventory_blocks WHERE product_id=$1 AND end_date >= current_date ORDER BY start_date`, [id]),
    one(`SELECT count(DISTINCT oi.order_id)::int bookings, coalesce(sum(oi.rental_net),0)::bigint gross, round(avg(oi.days)::numeric,1) avg_days FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=$1 AND o.paid_at IS NOT NULL`, [id]),
    q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='products' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [id]),
    hasPerm(c, 'audit.view') ? q(`SELECT created_at, admin_email, action, reason, before, after FROM cc_audit_log WHERE entity='products' AND entity_id=$1 ORDER BY created_at DESC LIMIT 50`, [id]) : Promise.resolve([]),
  ]);
  return c.json({ product: p, images, categories: cats, areas, hotels, reviews, reservations, blocks, sales, notes, history });
});

manage.post('/reviews/:id/moderate', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, z.object({ status: z.enum(['approved', 'rejected']), note: z.string().max(500).optional() }));
  await update(c, 'reviews', c.req.param('id'), { status: i.status, moderation_note: i.note ?? null }, `review.${i.status}`, i.note);
  return c.json({ ok: true });
});

const categoryInput = z.object({
  name: z.string().trim().min(2).max(80), slug: z.string().regex(/^[a-z0-9-]+$/).max(80), description: z.string().max(500).nullish(),
  icon: z.string().max(60).nullish(), imageUrl: z.string().url().max(500).nullish(), parentId: z.string().uuid().nullish(), sortOrder: z.number().int().default(0), isActive: z.boolean().default(true),
});
manage.post('/categories', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, categoryInput);
  const r = await one<any>(`INSERT INTO categories(name, slug, description, icon, image_url, parent_id, sort_order, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [i.name, i.slug, i.description ?? null, i.icon ?? null, i.imageUrl ?? null, i.parentId ?? null, i.sortOrder, i.isActive]).catch((e) => {
    if (e.code === '23505') throw conflict('slug_taken', 'That slug is already used.');
    throw e;
  });
  await audit(c, 'category.created', 'categories', r.id, { after: r });
  return c.json({ category: r });
});
manage.patch('/categories/:id', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, categoryInput.partial());
  if (i.parentId === c.req.param('id')) throw badRequest('bad_parent', 'A category cannot be its own parent.');
  const r = await update(c, 'categories', c.req.param('id'), {
    name: i.name, slug: i.slug, description: i.description, icon: i.icon, image_url: i.imageUrl, parent_id: i.parentId, sort_order: i.sortOrder, is_active: i.isActive,
  }, 'category.updated');
  return c.json({ category: r });
});

const hotelInput = z.object({
  serviceAreaId: z.string().uuid(), name: z.string().trim().min(2).max(160), slug: z.string().regex(/^[a-z0-9-]+$/).max(160),
  kind: z.enum(['hotel', 'hostel', 'resort', 'apartment', 'other']), address: z.string().trim().min(3).max(300),
  lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), description: z.string().max(2000).nullish(),
  isPartner: z.boolean().default(false), isActive: z.boolean().default(true),
});
manage.post('/hotels', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, hotelInput);
  const r = await one<any>(`INSERT INTO hotels(service_area_id, name, slug, kind, address, lat, lng, description, is_partner, partner_since, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $9 THEN current_date END, $10) RETURNING *`,
    [i.serviceAreaId, i.name, i.slug, i.kind, i.address, i.lat ?? null, i.lng ?? null, i.description ?? null, i.isPartner, i.isActive]).catch((e) => {
    if (e.code === '23505') throw conflict('slug_taken', 'That slug is already used.');
    throw e;
  });
  await audit(c, 'hotel.created', 'hotels', r.id, { after: r });
  return c.json({ hotel: r });
});
manage.patch('/hotels/:id', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, hotelInput.partial());
  const cur = await one<any>('SELECT is_partner FROM hotels WHERE id=$1', [c.req.param('id')]);
  if (!cur) throw notFound('Hotel');
  const r = await update(c, 'hotels', c.req.param('id'), {
    service_area_id: i.serviceAreaId, name: i.name, slug: i.slug, kind: i.kind, address: i.address, lat: i.lat, lng: i.lng, description: i.description,
    is_partner: i.isPartner, partner_since: i.isPartner === true && !cur.is_partner ? new Date().toISOString().slice(0, 10) : i.isPartner === false ? null : undefined, is_active: i.isActive,
  }, 'hotel.updated');
  return c.json({ hotel: r });
});

manage.patch('/service-areas/:id', async (c) => {
  requirePerm(c, 'catalog.manage');
  const i = await body(c, z.object({ isActive: z.boolean().optional(), radiusKm: z.number().positive().max(500).optional(), reason }));
  const r = await update(c, 'service_areas', c.req.param('id'), { is_active: i.isActive, radius_km: i.radiusKm }, 'destination.updated', i.reason);
  return c.json({ area: r });
});

// ───────────── orders ─────────────
manage.get('/orders/:id', async (c) => {
  requirePerm(c, 'orders.view');
  const id = c.req.param('id');
  const o = await one<any>(`SELECT o.*, a.name area_name, a.timezone, h.name hotel_name FROM orders o JOIN service_areas a ON a.id=o.service_area_id LEFT JOIN hotels h ON h.id=o.hotel_id WHERE o.id=$1`, [id]);
  if (!o) throw notFound('Order');
  delete o.guest_token_hash;
  delete o.idempotency_key;
  const [fulfillments, items, events, payments, refunds, payouts, deliveries, extensions, disputes, reservations, notes, history] = await Promise.all([
    q(`SELECT f.*, v.name vendor_name, v.stripe_account_id, cm.rate_bps snap_rate, cm.amount snap_commission, cm.adjusted_amount snap_adjusted FROM fulfillments f JOIN vendor_profiles v ON v.id=f.vendor_id LEFT JOIN commissions cm ON cm.fulfillment_id=f.id WHERE f.order_id=$1`, [id]),
    q(`SELECT id, fulfillment_id, product_id, product_name, product_image, quantity, start_date, end_date, days, plan, unit_price, rental_gross, quantity_discount, rental_net, deposit, reservation_id FROM order_items WHERE order_id=$1`, [id]),
    q(`SELECT e.created_at, e.kind, e.from_status, e.to_status, e.actor_type, e.note, f.vendor_id FROM order_events e LEFT JOIN fulfillments f ON f.id=e.fulfillment_id WHERE e.order_id=$1 ORDER BY e.created_at`, [id]),
    q(`SELECT id, kind, provider, provider_ref, amount, currency, status, processing_fee, receipt_url, created_at FROM payments WHERE order_id=$1 ORDER BY created_at`, [id]),
    q(`SELECT r.*, a.email created_by_email FROM refunds r LEFT JOIN users a ON a.id=r.created_by WHERE r.order_id=$1 ORDER BY r.created_at`, [id]),
    q(`SELECT p.* FROM payouts p JOIN fulfillments f ON f.id=p.fulfillment_id WHERE f.order_id=$1`, [id]),
    q(`SELECT d.* FROM deliveries d JOIN fulfillments f ON f.id=d.fulfillment_id WHERE f.order_id=$1 ORDER BY d.scheduled_date`, [id]),
    q(`SELECT * FROM rental_extensions WHERE order_id=$1 ORDER BY created_at`, [id]),
    q(`SELECT * FROM disputes WHERE order_id=$1 ORDER BY created_at`, [id]),
    q(`SELECT r.id, r.product_id, r.quantity, r.start_date, r.end_date, r.status, r.expires_at FROM inventory_reservations r WHERE r.order_id=$1`, [id]),
    q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='orders' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [id]),
    hasPerm(c, 'audit.view') ? q(`SELECT created_at, admin_email, action, reason, before, after FROM cc_audit_log WHERE entity='orders' AND entity_id=$1 ORDER BY created_at DESC LIMIT 50`, [id]) : Promise.resolve([]),
  ]);
  if (!hasPerm(c, 'customers.pii')) {
    o.customer_email = mask(o.customer_email, 'email');
    o.customer_phone = mask(o.customer_phone, 'phone');
    o.delivery_address = mask(o.delivery_address, 'text');
    o.room_number = o.room_number ? '•••' : null;
    o.billing = o.billing ? { masked: true } : null;
    o.lat = o.lng = null;
  } else await audit(c, 'data.viewed_sensitive', 'orders', id);
  return c.json({
    order: o, fulfillments: fulfillments.map((f: any) => ({ ...f, allowedTransitions: ADMIN_TRANSITIONS[f.status] ?? [] })),
    items, events, payments, refunds, payouts, deliveries, extensions, disputes, reservations, notes, history,
  });
});

manage.post('/fulfillments/:id/status', async (c) => {
  requirePerm(c, 'orders.manage');
  const i = await body(c, z.object({ to: z.string(), reason, confirm: z.literal(true) }));
  const f = await one<any>('SELECT id, order_id, status FROM fulfillments WHERE id=$1', [c.req.param('id')]);
  if (!f) throw notFound('Rental');
  if (!(ADMIN_TRANSITIONS[f.status] ?? []).includes(i.to)) throw conflict('invalid_transition', `A rental can't go from ${f.status} to ${i.to}.`);
  const res = await marketplaceAdmin('POST', `/fulfillments/${f.id}/status`, { to: i.to, note: i.reason });
  await audit(c, 'rental.status_changed', 'orders', f.order_id, { before: { fulfillment: f.id, status: f.status }, after: { status: i.to }, reason: i.reason });
  return c.json(res);
});

// ───────────── cases: disputes, tickets, inquiries ─────────────
manage.post('/cases/:entity/:id/assign', async (c) => {
  requirePerm(c, 'support.manage');
  const entity = c.req.param('entity');
  if (!['dispute', 'support_ticket', 'vendor_application', 'order'].includes(entity)) throw notFound();
  const i = await body(c, z.object({ assignedTo: z.string().uuid().nullable().optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }));
  if (i.assignedTo) {
    const ok = await one(`SELECT 1 FROM cc_admins WHERE id=$1 AND status='active'`, [i.assignedTo]);
    if (!ok) throw badRequest('bad_assignee', 'That team member is not active.');
  }
  const r = await one(`INSERT INTO cc_case_meta(entity, entity_id, assigned_to, priority) VALUES ($1,$2,$3,coalesce($4,'normal'))
     ON CONFLICT (entity, entity_id) DO UPDATE SET assigned_to = CASE WHEN $5 THEN $3 ELSE cc_case_meta.assigned_to END, priority = coalesce($4, cc_case_meta.priority), updated_at = now() RETURNING *`,
    [entity, c.req.param('id'), i.assignedTo ?? null, i.priority ?? null, i.assignedTo !== undefined]);
  await audit(c, 'case.assigned', entity, c.req.param('id'), { after: i });
  return c.json({ meta: r });
});

manage.get('/disputes/:id', async (c) => {
  requirePerm(c, 'support.view');
  const d = await one<any>(`SELECT d.*, o.number, o.id order_id, v.name vendor_name, m.assigned_to, m.priority FROM disputes d JOIN orders o ON o.id=d.order_id LEFT JOIN fulfillments f ON f.id=d.fulfillment_id LEFT JOIN vendor_profiles v ON v.id=f.vendor_id
      LEFT JOIN cc_case_meta m ON m.entity='dispute' AND m.entity_id=d.id WHERE d.id=$1`, [c.req.param('id')]);
  if (!d) throw notFound('Dispute');
  const messages = d.support_ticket_id ? await q(`SELECT author_role, body, created_at FROM support_messages WHERE ticket_id=$1 ORDER BY created_at`, [d.support_ticket_id]) : [];
  const notes = await q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='disputes' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [d.id]);
  const history = hasPerm(c, 'audit.view') ? await q(`SELECT created_at, admin_email, action, reason, after FROM cc_audit_log WHERE entity IN ('disputes','dispute') AND entity_id=$1 ORDER BY created_at DESC`, [d.id]) : [];
  return c.json({ dispute: d, messages, notes, history });
});

manage.post('/disputes/:id/status', async (c) => {
  requirePerm(c, 'support.manage');
  const i = await body(c, z.object({ status: z.enum(['under_review', 'resolved', 'rejected']), resolution: z.string().trim().max(2000).optional() }));
  if (i.status !== 'under_review' && !i.resolution) throw badRequest('resolution_required', 'Describe the resolution.');
  await update(c, 'disputes', c.req.param('id'), { status: i.status, resolution: i.resolution ?? null, resolved_at: i.status === 'under_review' ? null : new Date() }, `dispute.${i.status}`, i.resolution);
  return c.json({ ok: true });
});

manage.get('/tickets/:id', async (c) => {
  requirePerm(c, 'support.view');
  const t = await one<any>(`SELECT t.*, u.full_name user_name, u.email user_email, v.name vendor_name, o.number order_number, m.assigned_to, m.priority FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id
      LEFT JOIN vendor_profiles v ON v.id=t.vendor_id LEFT JOIN orders o ON o.id=t.order_id LEFT JOIN cc_case_meta m ON m.entity='support_ticket' AND m.entity_id=t.id WHERE t.id=$1`, [c.req.param('id')]);
  if (!t) throw notFound('Ticket');
  if (!hasPerm(c, 'customers.pii')) t.user_email = mask(t.user_email, 'email');
  const messages = await q(`SELECT m.author_role, m.body, m.created_at, u.full_name author FROM support_messages m LEFT JOIN users u ON u.id=m.author_user_id WHERE m.ticket_id=$1 ORDER BY m.created_at`, [t.id]);
  const notes = await q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='support_tickets' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [t.id]);
  return c.json({ ticket: t, messages, notes });
});

/** Replies are stored as support messages from "support" (visible to the customer in the marketplace). */
manage.post('/tickets/:id/reply', async (c) => {
  requirePerm(c, 'support.manage');
  const i = await body(c, z.object({ body: z.string().trim().min(1).max(5000), status: z.enum(['open', 'pending', 'resolved', 'closed']).optional() }));
  await tx(async (db) => {
    const t = await one('SELECT id FROM support_tickets WHERE id=$1 FOR UPDATE', [c.req.param('id')], db);
    if (!t) throw notFound('Ticket');
    await q(`INSERT INTO support_messages(ticket_id, author_user_id, author_role, body) VALUES ($1, NULL, 'support', $2)`, [c.req.param('id'), i.body], db);
    await q(`UPDATE support_tickets SET status = coalesce($2, 'pending'), updated_at = now() WHERE id=$1`, [c.req.param('id'), i.status ?? null], db);
    await audit(c, 'support.replied', 'support_tickets', c.req.param('id'), { after: { status: i.status ?? 'pending', length: i.body.length }, db });
  });
  return c.json({ ok: true });
});

manage.get('/inquiries/:id', async (c) => {
  requirePerm(c, 'support.view');
  const r = await one<any>(`SELECT i.*, a.full_name assignee FROM cc_inquiries i LEFT JOIN cc_admins a ON a.id=i.assigned_to WHERE i.id=$1`, [c.req.param('id')]);
  if (!r) throw notFound('Inquiry');
  if (!hasPerm(c, 'customers.pii')) { r.email = mask(r.email, 'email'); r.phone = mask(r.phone, 'phone'); }
  const notes = await q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='cc_inquiries' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [r.id]);
  return c.json({ inquiry: r, notes });
});
manage.patch('/inquiries/:id', async (c) => {
  requirePerm(c, 'support.manage');
  const i = await body(c, z.object({ status: z.enum(['new', 'in_progress', 'waiting', 'resolved', 'archived']).optional(), assignedTo: z.string().uuid().nullable().optional() }));
  const r = await update(c, 'cc_inquiries', c.req.param('id'), { status: i.status, assigned_to: i.assignedTo }, 'inquiry.updated');
  return c.json({ inquiry: { id: r.id, status: r.status } });
});
manage.post('/inquiries/:id/to-pipeline', async (c) => {
  requirePerm(c, 'vendors.manage');
  const i = await one<any>(`SELECT * FROM cc_inquiries WHERE id=$1 AND kind='hotel_partnership'`, [c.req.param('id')]);
  if (!i) throw notFound('Hotel partnership inquiry');
  const { city, country } = await body(c, z.object({ city: z.string().trim().min(2).max(80), country: z.string().length(2).optional() }));
  const r = await one<any>(`INSERT INTO cc_hotel_pipeline(name, city, country_code, contact_name, contact_email, inquiry_id, stage) VALUES ($1,$2,$3,$4,$5,$6,'contacted') RETURNING id`, [i.company ?? i.name, city, country?.toUpperCase() ?? null, i.name, i.email, i.id]);
  await q(`UPDATE cc_inquiries SET status='in_progress' WHERE id=$1 AND status='new'`, [i.id]);
  await audit(c, 'pipeline.created_from_inquiry', 'cc_hotel_pipeline', r.id, { after: { inquiry: i.id } });
  return c.json({ id: r.id });
});

const pipelineInput = z.object({
  name: z.string().trim().min(2).max(160), city: z.string().trim().min(2).max(80), countryCode: z.string().length(2).nullish(),
  contactName: z.string().max(120).nullish(), contactEmail: z.string().email().nullish(), stage: z.enum(['lead', 'contacted', 'negotiating', 'signed', 'lost']).default('lead'),
  ownerId: z.string().uuid().nullish(), notes: z.string().max(4000).nullish(), hotelId: z.string().uuid().nullish(),
});
manage.post('/hotel-pipeline', async (c) => {
  requirePerm(c, 'vendors.manage');
  const i = await body(c, pipelineInput);
  const r = await one<any>(`INSERT INTO cc_hotel_pipeline(name, city, country_code, contact_name, contact_email, stage, owner_id, notes, hotel_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [i.name, i.city, i.countryCode?.toUpperCase() ?? null, i.contactName ?? null, i.contactEmail ?? null, i.stage, i.ownerId ?? null, i.notes ?? null, i.hotelId ?? null]);
  await audit(c, 'pipeline.created', 'cc_hotel_pipeline', r.id, { after: r });
  return c.json({ lead: r });
});
manage.patch('/hotel-pipeline/:id', async (c) => {
  requirePerm(c, 'vendors.manage');
  const i = await body(c, pipelineInput.partial());
  const r = await update(c, 'cc_hotel_pipeline', c.req.param('id'), {
    name: i.name, city: i.city, country_code: i.countryCode, contact_name: i.contactName, contact_email: i.contactEmail, stage: i.stage, owner_id: i.ownerId, notes: i.notes, hotel_id: i.hotelId,
  }, 'pipeline.updated');
  return c.json({ lead: r });
});

// ───────────── customers ─────────────
manage.get('/customers/:id', async (c) => {
  requirePerm(c, 'customers.view');
  const id = c.req.param('id');
  const u = await one<any>(`SELECT id, email, full_name, phone, locale, currency, marketing_opt_in, analytics_consent, email_verified_at, deleted_at, created_at, updated_at,
      ARRAY(SELECT role FROM user_roles WHERE user_id=users.id) roles FROM users WHERE id=$1`, [id]);
  if (!u) throw notFound('Customer');
  const [orders, stats, tickets, disputes, consents, refunds, vendors, activity, privacy, sessions, notes, history] = await Promise.all([
    q(`SELECT id, number, payment_status, total, start_date, end_date, created_at, (SELECT string_agg(DISTINCT status, ', ') FROM fulfillments WHERE order_id=orders.id) statuses FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, [id]),
    one(`SELECT count(*) FILTER (WHERE paid_at IS NOT NULL)::int bookings, coalesce(sum(total - deposits) FILTER (WHERE paid_at IS NOT NULL),0)::bigint spent, coalesce(sum(amount_refunded),0)::bigint refunded, min(paid_at) first_order, max(paid_at) last_order FROM orders WHERE user_id=$1`, [id]),
    q(`SELECT id, subject, status, created_at FROM support_tickets WHERE user_id=$1 ORDER BY created_at DESC`, [id]),
    q(`SELECT d.id, d.kind, d.status, d.created_at, o.number FROM disputes d JOIN orders o ON o.id=d.order_id WHERE o.user_id=$1 ORDER BY d.created_at DESC`, [id]),
    q(`SELECT kind, version, granted, created_at FROM consent_records WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`, [id]),
    q(`SELECT r.amount, r.reason, r.status, r.created_at, o.number FROM refunds r JOIN orders o ON o.id=r.order_id WHERE o.user_id=$1 ORDER BY r.created_at DESC`, [id]),
    q(`SELECT v.id, v.name, m.role FROM vendor_members m JOIN vendor_profiles v ON v.id=m.vendor_id WHERE m.user_id=$1`, [id]),
    q(`SELECT name, created_at FROM analytics_events WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30`, [id]),
    q(`SELECT id, kind, status, due_at FROM cc_privacy_requests WHERE user_id=$1 ORDER BY received_at DESC`, [id]),
    one(`SELECT count(*)::int active, max(last_seen_at) last_seen FROM sessions WHERE user_id=$1 AND expires_at > now()`, [id]),
    q(`SELECT n.id, n.body, n.created_at, a.full_name author FROM cc_notes n LEFT JOIN cc_admins a ON a.id=n.admin_id WHERE n.entity='users' AND n.entity_id=$1 ORDER BY n.created_at DESC`, [id]),
    hasPerm(c, 'audit.view') ? q(`SELECT created_at, admin_email, action, reason FROM cc_audit_log WHERE entity='users' AND entity_id=$1 ORDER BY created_at DESC LIMIT 50`, [id]) : Promise.resolve([]),
  ]);
  const acq = await one(`SELECT first_touch FROM cc_identity_links WHERE user_id=$1 ORDER BY linked_at LIMIT 1`, [id]);
  if (hasPerm(c, 'customers.pii')) await audit(c, 'data.viewed_sensitive', 'users', id);
  else { u.email = mask(u.email, 'email'); u.phone = mask(u.phone, 'phone'); }
  return c.json({ customer: u, stats, orders, tickets, disputes, consents, refunds, vendors, activity, privacy, sessions, acquisition: (acq as any)?.first_touch ?? null, notes, history });
});

/** Ends every marketplace session of the account (e.g. suspected takeover). */
manage.post('/customers/:id/sign-out', async (c) => {
  requirePerm(c, 'customers.manage');
  const { reason: why } = await body(c, z.object({ reason }));
  const r = await q(`DELETE FROM sessions WHERE user_id=$1 RETURNING id`, [c.req.param('id')]);
  await audit(c, 'customer.signed_out_everywhere', 'users', c.req.param('id'), { after: { sessions: r.length }, reason: why });
  return c.json({ sessionsEnded: r.length });
});

manage.post('/privacy-requests', async (c) => {
  requirePerm(c, 'privacy.manage');
  const i = await body(c, z.object({ email: z.string().email(), kind: z.enum(['access', 'export', 'deletion', 'rectification', 'restriction', 'objection']), notes: z.string().max(2000).optional() }));
  const u = await one<any>('SELECT id FROM users WHERE email=$1', [i.email]);
  const r = await one<any>(`INSERT INTO cc_privacy_requests(user_id, email, kind, notes) VALUES ($1,$2,$3,$4) RETURNING *`, [u?.id ?? null, i.email, i.kind, i.notes ?? null]);
  await audit(c, 'privacy.request_logged', 'cc_privacy_requests', r.id, { after: { kind: i.kind, matchedAccount: !!u } });
  return c.json({ request: r });
});
manage.patch('/privacy-requests/:id', async (c) => {
  const a = requirePerm(c, 'privacy.manage');
  const i = await body(c, z.object({ status: z.enum(['received', 'verifying', 'in_progress', 'completed', 'rejected']), notes: z.string().max(2000).optional() }));
  const r = await update(c, 'cc_privacy_requests', c.req.param('id'), { status: i.status, notes: i.notes, handled_by: a.id, completed_at: ['completed', 'rejected'].includes(i.status) ? new Date() : null }, 'privacy.request_updated');
  return c.json({ request: r });
});
/** Personal data export (JSON) for an access/portability request. Financial records are included, secrets are not. */
manage.get('/privacy-requests/:id/export', async (c) => {
  requirePerm(c, 'privacy.manage', 'customers.pii');
  const r = await one<any>('SELECT * FROM cc_privacy_requests WHERE id=$1', [c.req.param('id')]);
  if (!r?.user_id) throw badRequest('no_account', 'No marketplace account matches this request.');
  const uid = r.user_id;
  const [user, orders, favorites, places, consents, tickets, reviews, notifications] = await Promise.all([
    one(`SELECT id, email, full_name, phone, locale, currency, marketing_opt_in, analytics_consent, created_at FROM users WHERE id=$1`, [uid]),
    q(`SELECT number, created_at, paid_at, payment_status, total, currency, delivery_address, accommodation_name, start_date, end_date,
         (SELECT json_agg(json_build_object('product', product_name, 'quantity', quantity, 'start', start_date, 'end', end_date, 'price', rental_net)) FROM order_items WHERE order_id=orders.id) items FROM orders WHERE user_id=$1`, [uid]),
    q(`SELECT p.name, f.created_at FROM favorites f JOIN products p ON p.id=f.product_id WHERE f.user_id=$1`, [uid]),
    q(`SELECT label, address, room_number, created_at FROM saved_places WHERE user_id=$1`, [uid]),
    q(`SELECT kind, version, granted, created_at FROM consent_records WHERE user_id=$1`, [uid]),
    q(`SELECT t.subject, t.created_at, (SELECT json_agg(json_build_object('from', author_role, 'body', body, 'at', created_at)) FROM support_messages WHERE ticket_id=t.id) messages FROM support_tickets t WHERE t.user_id=$1`, [uid]),
    q(`SELECT rating, title, body, created_at FROM reviews WHERE user_id=$1`, [uid]),
    q(`SELECT title, body, created_at FROM notifications WHERE user_id=$1`, [uid]),
  ]);
  await audit(c, 'privacy.data_exported', 'cc_privacy_requests', r.id, { after: { userId: uid } });
  return new Response(JSON.stringify({ generatedAt: new Date(), subject: user, orders, favorites, savedPlaces: places, consents, supportTickets: tickets, reviews, notifications }, null, 2), {
    headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="roomsir-data-export-${r.id}.json"`, 'cache-control': 'no-store' },
  });
});
