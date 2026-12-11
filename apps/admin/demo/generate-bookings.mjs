// Places sample bookings through the real marketplace API (PAYMENTS_MODE=dev), drives each rental through
// its lifecycle as the vendor would, and records a wall-clock window per order so shift.sql can move the
// order (and everything it created) back to its intended booking date.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(new URL('../../../server/package.json', import.meta.url));
const pg = require('pg');
const db = new pg.Pool({ connectionString: process.env.DEMO_DATABASE_URL ?? 'postgresql://roomsir:roomsir@localhost:5432/roomsir_demo_build' });
const API = process.env.MARKETPLACE_API ?? 'http://localhost:8787/api';

let seed = Number(process.argv[3] ?? 20261207);
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(ip) { this.ip = ip; this.jar = {}; }
  async req(method, path, body) {
    const r = await fetch(API + path, { method, headers: { 'x-requested-with': 'roomsir', 'x-forwarded-for': this.ip, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const d = await r.json().catch(() => null);
    if (r.status >= 400) throw Object.assign(new Error(`${method} ${path} → ${r.status} ${JSON.stringify(d).slice(0, 300)}`), { status: r.status, d });
    return d;
  }
}

const FIRST = ['Anna', 'Lukas', 'Sofia', 'Mateo', 'Emma', 'Noah', 'Mia', 'Oliver', 'Léa', 'Hugo', 'Elena', 'Marco', 'Ines', 'Jonas', 'Clara', 'Liam', 'Maja', 'Pedro', 'Chloé', 'Erik', 'Laura', 'Tomás', 'Hannah', 'Felix', 'Nora', 'Daniel', 'Julia', 'Kai', 'Aisha', 'Rui', 'Ingrid', 'Sam'];
const LAST = ['Berg', 'Müller', 'Rossi', 'García', 'Dubois', 'Silva', 'Novak', 'Jansen', 'Kowalski', 'Lindqvist', 'Costa', 'Ozols', 'Kalniņa', 'Fischer', 'Moreau', 'Santos', 'Brown', 'Nielsen', 'Ferreira', 'Weber', 'Martin', 'Bērziņš'];

const products = (await db.query(`SELECT p.id, p.name, p.min_rental_days, p.lead_days, array_agg(x.service_area_id) areas FROM products p JOIN product_service_areas x ON x.product_id=p.id WHERE p.status='active' GROUP BY p.id`)).rows;
const areas = (await db.query(`SELECT id, name FROM service_areas`)).rows;
const hotels = (await db.query(`SELECT id, name, service_area_id FROM hotels`)).rows;
const areaWeights = { Riga: 0.5, Lisbon: 0.3, Barcelona: 0.2 };
const pickArea = () => { const x = rnd(); let acc = 0; for (const a of areas) { acc += areaWeights[a.name] ?? 0.1; if (x < acc) return a; } return areas[0]; };

const vendor = new Client('10.1.0.2'); await vendor.req('POST', '/auth/sign-in', { email: 'vendor@roomsir.test', password: 'roomsir-demo-1' });
const admin = new Client('10.1.0.3'); await admin.req('POST', '/auth/sign-in', { email: 'admin@roomsir.test', password: 'roomsir-demo-1' });


const N = Number(process.argv[2] ?? 120);
const ages = Array.from({ length: N }, () => Math.floor(Math.pow(rnd(), 1.6) * 120)).sort((a, b) => b - a);
const customers = [];
const placed = [];
const w1 = [];
const CHAIN = ['confirmed', 'out_for_delivery', 'delivered', 'active', 'awaiting_collection', 'returned', 'completed'];
const fails = {};
const fail = (stage, e) => { fails[stage] = (fails[stage] ?? 0) + 1; if (fails[stage] <= 3) console.warn(stage, e.message); };

// Runs SQL updates with user triggers disabled, so updated_at triggers don't overwrite shifted times.
async function withTriggersOff(fn) {
  const c = await db.connect();
  const tables = (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname='public'`)).rows.map((r) => r.tablename);
  try {
    await c.query('BEGIN');
    for (const t of tables) await c.query(`ALTER TABLE public."${t}" DISABLE TRIGGER USER`);
    await fn(c);
    for (const t of tables) await c.query(`ALTER TABLE public."${t}" ENABLE TRIGGER USER`);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
const cols = async (c, type) => (await c.query(`SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema='public' AND data_type=$1`, [type])).rows;
const orderLinked = async (c) => (await c.query(`SELECT table_name t, bool_or(column_name='order_id') has_order, bool_or(column_name='fulfillment_id') has_ful FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('order_id','fulfillment_id') GROUP BY 1`)).rows;

/** Every timestamptz inside a window moves back by that window's number of days. */
async function shiftWindows(c, windows) {
  await c.query(`CREATE TEMP TABLE IF NOT EXISTS w(s timestamptz, e timestamptz, d int); TRUNCATE w`);
  for (const x of windows) await c.query('INSERT INTO w VALUES ($1,$2,$3)', [x.s, x.e, x.d]);
  for (const { t, c: col } of await cols(c, 'timestamp with time zone'))
    await c.query(`UPDATE public."${t}" x SET "${col}" = x."${col}" - make_interval(days => w.d) FROM w WHERE x."${col}" >= w.s AND x."${col}" < w.e AND w.d <> 0`);
}

// ── Phase 1: book and pay ──
for (let k = 0; k < N; k++) {
  const age = ages[k];
  const ws = new Date();
  await sleep(10);
  try {
    let cust;
    if (customers.length > 4 && chance(0.28)) cust = pick(customers);
    else {
      const c = new Client(`10.${ri(20, 250)}.${ri(0, 250)}.${ri(1, 250)}`);
      const first = pick(FIRST), last = pick(LAST);
      const email = `${first.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}.${last.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}${ri(1, 999)}@example.com`;
      await c.req('POST', '/auth/sign-up', { email, password: 'demo-password-123', fullName: `${first} ${last}`, marketingOptIn: chance(0.4) });
      cust = { c, name: `${first} ${last}`, email };
      customers.push(cust);
    }
    await db.query(`DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id=(SELECT id FROM users WHERE email=$1))`, [cust.email]);
    const area = pickArea();
    const hotel = chance(0.65) ? pick(hotels.filter((h) => h.service_area_id === area.id)) : null;
    const lead = ri(2, 9);
    const avail = products.filter((p) => p.areas.includes(area.id));
    const nItems = chance(0.55) ? 1 : chance(0.7) ? 2 : 3;
    const chosen = [...new Set(Array.from({ length: nItems }, () => pick(avail)))];
    const len = ri(2, 8);
    let cart;
    for (const p of chosen) {
      const L = Math.max(lead, p.lead_days + 1);
      try {
        cart = await cust.c.req('POST', '/cart/items', { productId: p.id, quantity: chance(0.12) ? 2 : 1, startDate: day(L), endDate: day(L + Math.max(len, p.min_rental_days) - 1), serviceAreaId: area.id, hotelId: hotel?.id ?? null });
      } catch (e) { if (e.status !== 409) throw e; }
    }
    if (!cart?.items?.length) { fail('no-items', new Error('nothing available')); continue; }
    const checkout = {
      customer: { fullName: cust.name, email: cust.email, phone: `+371 2${ri(1000000, 9999999)}` },
      delivery: { serviceAreaId: area.id, hotelId: hotel?.id ?? null, accommodationName: hotel ? null : 'Private apartment', address: hotel ? hotel.name : `${pick(['Brīvības iela', 'Rua Augusta', 'Carrer de Mallorca', 'Elizabetes iela', 'Avenida da Liberdade'])} ${ri(1, 120)}`, roomNumber: hotel ? String(ri(101, 640)) : null },
      consents: { terms: true, cancellationPolicy: true },
      promoCode: chance(0.12) ? 'DEMO10' : null,
      idempotencyKey: `demo-${k}-${Date.now()}`,
      expectedTotal: cart.quote.total,
    };
    let s;
    for (let attempt = 0; attempt < 3 && !s; attempt++) {
      try { s = await cust.c.req('POST', '/checkout/session', checkout); }
      catch (e) {
        if (e.d?.error?.code === 'price_changed') checkout.expectedTotal = e.d.error.details.total;
        else if (checkout.promoCode) checkout.promoCode = null;
        else throw e;
      }
    }
    if (!s) throw new Error('checkout failed');
    const abandoned = chance(0.08);
    if (!abandoned) await cust.c.req('POST', `/checkout/test-payment/${s.orderId}`);
    placed.push({ k, orderId: s.orderId, age, cust, abandoned });
  } catch (e) { fail('place', e); }
  await sleep(10);
  w1.push({ s: ws.toISOString(), e: new Date().toISOString(), d: age });
}
const phase1End = new Date().toISOString();
console.log('placed', placed.length, 'customers', customers.length);

// ── Phase 2: move each booking (and everything it created) back to its booking date ──
await withTriggersOff(async (c) => {
  // Order-linked dates and future timestamps move with their order.
  await c.query(`CREATE TEMP TABLE om(order_id uuid, d int)`);
  for (const p of placed) await c.query('INSERT INTO om VALUES ($1,$2)', [p.orderId, p.age]);
  const linked = await orderLinked(c);
  const dateCols = await cols(c, 'date');
  const tsCols = await cols(c, 'timestamp with time zone');
  for (const l of linked) {
    const join = l.has_order ? `om.order_id = x.order_id` : `om.order_id = (SELECT order_id FROM fulfillments f WHERE f.id = x.fulfillment_id)`;
    for (const { c: col } of dateCols.filter((d) => d.t === l.t)) await c.query(`UPDATE public."${l.t}" x SET "${col}" = x."${col}" - om.d FROM om WHERE ${join}`);
    for (const { c: col } of tsCols.filter((d) => d.t === l.t)) await c.query(`UPDATE public."${l.t}" x SET "${col}" = x."${col}" - make_interval(days => om.d) FROM om WHERE ${join} AND x."${col}" > $1`, [phase1End]);
  }
  for (const { c: col } of dateCols.filter((d) => d.t === 'orders')) await c.query(`UPDATE orders x SET "${col}" = x."${col}" - om.d FROM om WHERE om.order_id = x.id`);
  for (const { c: col } of tsCols.filter((d) => d.t === 'orders')) await c.query(`UPDATE orders x SET "${col}" = x."${col}" - make_interval(days => om.d) FROM om WHERE om.order_id = x.id AND x."${col}" > $1`, [phase1End]);
  await shiftWindows(c, w1);
});
console.log('shifted bookings');

// ── Phase 3: run each rental's lifecycle (allowed now that its dates are in the past) ──
const today = day(0);
const w3 = [];
for (const p of placed.filter((x) => !x.abandoned)) {
  const ws = new Date();
  await sleep(10);
  const fs = (await db.query('SELECT id, start_date::text s, end_date::text e, status FROM fulfillments WHERE order_id=$1', [p.orderId])).rows;
  let lastEnd = -999;
  for (const f of fs) {
    const S = Math.round((Date.parse(f.s) - Date.parse(today)) / 864e5);
    const E = Math.round((Date.parse(f.e) - Date.parse(today)) / 864e5);
    lastEnd = Math.max(lastEnd, E);
    try {
      if (chance(0.06) && S > -2) { await p.cust.c.req('POST', `/rentals/${p.orderId}/fulfillments/${f.id}/cancel`, { reason: pick(['Change of travel plans', 'Booked by mistake', 'Trip cancelled']) }); continue; }
      let target;
      if (E < -2) target = 'completed';
      else if (E < 0) target = chance(0.5) ? 'returned' : 'awaiting_collection';
      else if (S <= 0) target = S === 0 ? 'delivered' : 'active';
      else if (S === 1) target = chance(0.5) ? 'out_for_delivery' : 'confirmed';
      else target = chance(0.75) ? 'confirmed' : 'awaiting_vendor_confirmation';
      let cur = f.status;
      for (const step of CHAIN) {
        if (CHAIN.indexOf(step) <= CHAIN.indexOf(cur)) continue;
        if (CHAIN.indexOf(step) > CHAIN.indexOf(target)) break;
        await vendor.req('POST', `/vendor/fulfillments/${f.id}/status`, { to: step });
        cur = step;
      }
      if (target === 'completed' && chance(0.45)) {
        for (const it of (await db.query('SELECT id FROM order_items WHERE fulfillment_id=$1', [f.id])).rows) {
          const rating = pick([5, 5, 5, 5, 4, 4, 4, 3, 5, 2]);
          await p.cust.c.req('POST', '/rentals/reviews', { orderItemId: it.id, rating, title: rating >= 4 ? pick(['Great experience', 'Exactly as described', 'Saved our trip', 'Smooth delivery']) : pick(['Okay overall', 'Arrived late']), body: rating >= 4 ? pick(['Delivered to the hotel reception right on time and collected without any hassle.', 'Everything worked perfectly and the instructions were clear.', 'Much easier than bringing our own. Would rent again.']) : pick(['The item worked but delivery was a couple of hours later than promised.', 'Fine, but one accessory was missing.']) }).catch((e) => fail('review', e));
        }
      }
      if (['active', 'delivered', 'awaiting_collection', 'returned', 'completed'].includes(target) && chance(0.06)) {
        await p.cust.c.req('POST', `/rentals/${p.orderId}/disputes`, { fulfillmentId: f.id, kind: pick(['damage', 'missing_item', 'quality']), description: pick(['One of the controllers stopped working on the second day.', 'The charger was missing from the box when it arrived.', 'The screen has a scratch that was not mentioned in the listing.']) }).catch((e) => fail('dispute', e));
      }
    } catch (e) { fail('lifecycle', e); }
  }
  if (chance(0.05)) {
    const o = (await db.query('SELECT total FROM orders WHERE id=$1', [p.orderId])).rows[0];
    await admin.req('POST', `/admin/orders/${p.orderId}/refunds`, { amount: Math.round(o.total * 0.2), reason: 'Goodwill credit for late delivery', idempotencyKey: `demo-refund-${p.k}` }).catch((e) => fail('refund', e));
  }
  if (chance(0.08)) {
    await p.cust.c.req('POST', '/rentals/support/tickets', { subject: pick(['Can I extend my rental?', 'Delivery time question', 'Invoice for my company', 'How do I return the item?']), message: pick(['Hi! We are staying two more nights, is it possible to keep everything a bit longer?', 'Could you deliver before 10:00? We leave for a tour early.', 'I need an invoice with our company VAT number, please.']), orderId: p.orderId, kind: 'question' }).catch((e) => fail('ticket', e));
  }
  await sleep(10);
  // Lifecycle actions land around the end of the rental (never in the future).
  w3.push({ s: ws.toISOString(), e: new Date().toISOString(), d: Math.max(0, -lastEnd - 1) });
}
await withTriggersOff((c) => shiftWindows(c, w3));
console.log('lifecycle done; failures:', fails);
writeFileSync(new URL('./phases.json', import.meta.url), JSON.stringify({ phase1End, end: new Date().toISOString() }));
await db.end();
