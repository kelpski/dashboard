// Synthetic consented analytics for the demo snapshot. Deterministic.
const { Client } = require(require('path').join(__dirname, '../../../server/node_modules/pg'));
let s = 4242; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const wpick = (pairs) => { let t = pairs.reduce((x, p) => x + p[1], 0) * rnd(); for (const [v, w] of pairs) { if ((t -= w) <= 0) return v; } return pairs[0][0]; };
const uuid = () => require('crypto').randomUUID();
const DAY = 864e5;
(async () => {
  const db = new Client({ connectionString: process.env.DEMO_DATABASE_URL ?? 'postgres://roomsir:roomsir@localhost:5432/roomsir_demo_build' });
  await db.connect();
  await db.query("DELETE FROM cc_events; DELETE FROM cc_identity_links");
  const areas = (await db.query('SELECT id, name FROM service_areas')).rows;
  const products = (await db.query("SELECT id, name FROM products WHERE status='active'")).rows;
  const orders = (await db.query("SELECT o.id, o.user_id, o.created_at, o.service_area_id, (SELECT array_agg(product_id::text) FROM order_items WHERE order_id=o.id) items FROM orders o ORDER BY created_at")).rows;
  const now = Date.now(), start = now - 125 * DAY;
  const rows = [];
  const sources = [
    [{ }, 30], [{ referrer_host: 'www.google.com' }, 22], [{ referrer_host: 'www.instagram.com' }, 6], [{ referrer_host: 'www.tripadvisor.com' }, 4],
    [{ utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'riga-search', referrer_host: 'www.google.com' }, 12, 'riga-search'],
    [{ utm_source: 'instagram', utm_medium: 'paid_social', utm_campaign: 'lisbon-summer', referrer_host: 'l.instagram.com' }, 12, 'lisbon-summer'],
    [{ utm_source: 'hotel_qr', utm_medium: 'offline', utm_campaign: 'hotel-qr' }, 8, 'hotel-qr'],
    [{ utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'monthly-news' }, 5, 'monthly-news'],
  ];
  const campaignWindow = { 'riga-search': [now - 90 * DAY, now], 'lisbon-summer': [now - 70 * DAY, now - 20 * DAY], 'hotel-qr': [now - 48 * DAY, now], 'monthly-news': [now - 100 * DAY, now] };
  const pickSource = (t) => { for (;;) { const i = wpick(sources.map((x, i) => [i, x[1]])); const c = sources[i][2]; if (!c || (t >= campaignWindow[c][0] && t <= campaignWindow[c][1])) return sources[i][0]; } };
  const countries = [['LV', 18], ['DE', 16], ['GB', 14], ['PT', 10], ['ES', 10], ['US', 9], ['FR', 7], ['NL', 5], ['SE', 4], ['IT', 4], ['FI', 3]];
  const envs = [[{ device: 'mobile', os: 'iOS', browser: 'Safari' }, 34], [{ device: 'mobile', os: 'Android', browser: 'Chrome' }, 24], [{ device: 'desktop', os: 'macOS', browser: 'Safari' }, 12], [{ device: 'desktop', os: 'Windows', browser: 'Chrome' }, 16], [{ device: 'desktop', os: 'macOS', browser: 'Chrome' }, 6], [{ device: 'desktop', os: 'Windows', browser: 'Edge' }, 4], [{ device: 'tablet', os: 'iPadOS', browser: 'Safari' }, 4]];
  const pages = [['/', 70], ['/how-it-works', 10], ['/partners', 6], ['/faq', 8], ['/cities/riga', 3], ['/cities/lisbon', 2], ['/cities/barcelona', 1]];
  const sections = ['hero', 'how_it_works', 'journey', 'categories', 'cities', 'partners', 'faq', 'footer'];
  const faqs = ['Where do you deliver?', 'Is there a deposit?', 'Can I extend my rental?', 'What if something breaks?', 'How is it delivered?'];
  const queries = [['stroller', 12], ['bike', 14], ['e-bike', 8], ['camera', 9], ['gopro', 6], ['projector', 5], ['monitor', 6], ['baby cot', 5], ['surfboard', 4], ['kayak', 3], ['drone', 3], ['ps5', 2], ['tripod', 2]];
  const zeroQ = new Set(['surfboard', 'kayak', 'drone', 'ps5']);
  function visit(t0, opts = {}) {
    const anon = opts.anon ?? uuid(), sess = uuid();
    const src = opts.src ?? pickSource(t0), env = wpick(envs.map((e) => [e[0], e[1]])), country = opts.country ?? wpick(countries);
    const base = { anon_id: anon, session_id: sess, country, ...env, ...src };
    let t = t0; const add = (name, platform, extra = {}) => { t += (3 + rnd() * 25) * 1000; rows.push({ ...base, name, platform, occurred_at: new Date(t), ...extra }); };
    const page = wpick(pages);
    add('marketing_page_view', 'marketing', { page });
    add('web_vitals', 'marketing', { page, props: { metric: 'LCP', value: Math.round((env.device === 'mobile' ? 1700 : 1100) + rnd() * 1600) } });
    add('web_vitals', 'marketing', { page, props: { metric: 'CLS', value: +(rnd() * 0.12).toFixed(3) } });
    add('web_vitals', 'marketing', { page, props: { metric: 'INP', value: Math.round(60 + rnd() * 220) } });
    const engaged = opts.convert || rnd() < 0.62;
    if (!engaged) return { anon, src, t };
    const depthN = opts.convert ? 4 + Math.floor(rnd() * 5) : 1 + Math.floor(rnd() * 7);
    for (let i = 0; i < depthN && i < sections.length; i++) {
      add('marketing_section_view', 'marketing', { page, props: { section: sections[i], durationMs: Math.round(2000 + rnd() * 14000) } });
      if ([2, 4, 6].includes(i)) add('scroll_depth_reached', 'marketing', { page, props: { depth: i === 2 ? 25 : i === 4 ? 50 : 75 } });
      if (sections[i] === 'journey') { add('animation_chapter_completed', 'marketing', { page, props: { chapter: pick(['order', 'delivery', 'enjoy', 'collection']) } }); if (rnd() < 0.3) add('journey_scrubber_used', 'marketing', { page }); }
      if (sections[i] === 'faq' && rnd() < 0.5) add('faq_opened', 'marketing', { page, props: { faq: pick(faqs) } });
    }
    if (depthN >= 7) add('scroll_depth_reached', 'marketing', { page, props: { depth: 100 } });
    if (rnd() < 0.15 && page !== '/') add('marketing_page_view', 'marketing', { page: '/' });
    if (!opts.convert && rnd() < 0.03) add('app_download_link_clicked', 'marketing', { page, props: { store: pick(['app_store', 'google_play']), section: 'footer' } });
    if (!opts.convert && rnd() < 0.015) add('partnership_form_submitted', 'marketing', { page: '/partners', props: { form: 'hotel_partnership' } });
    const goes = opts.convert || rnd() < 0.22;
    if (!goes) return { anon, src, t };
    const sect = pick(['hero', 'categories', 'cities', 'footer']);
    add('marketing_cta_clicked', 'marketing', { page, props: { cta: 'open_marketplace', section: sect, target: 'marketplace' } });
    add('marketplace_redirect', 'marketing', { page, props: { cta: 'open_marketplace', section: sect, target: 'marketplace' } });
    add('marketplace_session_started', 'marketplace', { page: '/' });
    const area = opts.area ?? pick(areas).id;
    add('destination_selected', 'marketplace', { page: '/', props: { serviceAreaId: area } });
    const nq = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < nq; i++) { const q = wpick(queries); add('product_searched', 'marketplace', { page: '/search', props: { query: q, resultCount: zeroQ.has(q) ? 0 : 1 + Math.floor(rnd() * 6), serviceAreaId: area } }); }
    const viewed = opts.items ?? (rnd() < 0.8 ? [pick(products).id] : []);
    for (const pid of viewed) { add('product_viewed', 'marketplace', { page: '/products/' + pid, entity_type: 'product', entity_id: pid, props: { productId: pid } }); }
    if (viewed.length && (opts.convert || rnd() < 0.35)) {
      add('rental_dates_selected', 'marketplace', { page: '/products/' + viewed[0], props: { days: 2 + Math.floor(rnd() * 6) } });
      if (!opts.convert) { add('cart_item_added', 'marketplace', { page: '/products/' + viewed[0], entity_type: 'product', entity_id: viewed[0], props: { productId: viewed[0] } }); if (rnd() < 0.4) add('checkout_started', 'marketplace', { page: '/checkout' }); }
    }
    return { anon, src, t };
  }
  // Background traffic, growing over time with a weekend bump.
  for (let d = start; d < now; d += DAY) {
    const age = (now - d) / DAY, dow = new Date(d).getUTCDay();
    const n = Math.round((14 + (125 - age) * 0.32) * (dow === 0 || dow === 6 ? 1.25 : 1) * (0.8 + rnd() * 0.4));
    for (let i = 0; i < n; i++) { const t = d + (7 + rnd() * 15) * 3600e3; if (t < now - 60e3) visit(t); }
  }
  // Journeys behind real orders: visit shortly before checkout; link the visitor to the customer.
  const links = [];
  for (const o of orders) {
    if (!o.user_id) continue;
    const ct = new Date(o.created_at).getTime(); if (ct - 30 * 60e3 < start) continue;
    const v = visit(ct - (8 + rnd() * 20) * 60e3, { convert: true, area: o.service_area_id, items: (o.items || []).slice(0, 2) });
    const ft = { utm_source: v.src.utm_source ?? null, utm_medium: v.src.utm_medium ?? null, utm_campaign: v.src.utm_campaign ?? null, referrer_host: v.src.referrer_host ?? null, landing_page: '/' };
    for (const r of rows) if (r.anon_id === v.anon && r.platform === 'marketplace') r.user_id = o.user_id;
    if (!links.find((l) => l.user_id === o.user_id)) links.push({ anon_id: v.anon, user_id: o.user_id, first_touch: ft, linked_at: new Date(ct) });
  }
  console.log('events', rows.length, 'links', links.length);
  const cols = ['event_id', 'name', 'platform', 'occurred_at', 'received_at', 'app_version', 'session_id', 'anon_id', 'user_id', 'page', 'entity_type', 'entity_id', 'utm_source', 'utm_medium', 'utm_campaign', 'referrer_host', 'country', 'device', 'os', 'browser', 'consent', 'props'];
  for (let i = 0; i < rows.length; i += 2000) {
    const chunk = rows.slice(i, i + 2000), vals = [], ph = [];
    chunk.forEach((r, j) => {
      const rec = { event_id: uuid(), received_at: new Date(r.occurred_at.getTime() + 1500), app_version: r.platform === 'marketing' ? 'web-1.4.0' : 'app-2.3.1', consent: 'analytics', props: JSON.stringify(r.props ?? {}), ...r, props: JSON.stringify(r.props ?? {}) };
      rec.received_at = new Date(r.occurred_at.getTime() + 1500); rec.event_id = rec.event_id ?? uuid();
      ph.push('(' + cols.map((_, k) => '$' + (j * cols.length + k + 1)).join(',') + ')');
      for (const c of cols) vals.push(rec[c] ?? null);
    });
    await db.query(`INSERT INTO cc_events(${cols.join(',')}) VALUES ${ph.join(',')}`, vals);
  }
  for (const l of links) await db.query('INSERT INTO cc_identity_links(anon_id, user_id, first_touch, linked_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [l.anon_id, l.user_id, JSON.stringify(l.first_touch), l.linked_at]);
  await db.end();
})().catch((e) => { console.error(e); process.exit(1); });
