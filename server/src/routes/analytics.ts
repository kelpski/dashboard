import { Hono } from 'hono';
import { JOURNEY_STAGES } from '@roomsir-cc/shared';
import { one, q } from '../db';
import { perm } from '../lib/auth';
import { rangeFrom, series } from './dashboard';
import { googleStatus, ga4Report, searchConsoleReport } from '../services/google';

export const analytics = new Hono();
analytics.use('*', perm('analytics.view'));

const EV = `cc_events WHERE NOT is_internal AND occurred_at >= $1 AND occurred_at < $2`;

/** Shared header: how much data exists and how fresh it is, so empty charts are explained. */
async function freshness(platform: string | null, from: Date, to: Date) {
  return one<any>(
    `SELECT count(*)::int events, max(received_at) last_received, min(occurred_at) first_event,
            (SELECT max(received_at) FROM cc_events ${platform ? 'WHERE platform = $3' : ''}) ever_received
       FROM cc_events WHERE occurred_at >= $1 AND occurred_at < $2 ${platform ? 'AND platform = $3' : ''}`,
    platform ? [from, to, platform] : [from, to],
  );
}

// ───────────── roomsir.com ─────────────
analytics.get('/website', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const W = `${EV} AND platform='marketing'`;
  const [summary, trend, sources, referrers, landing, exits, devices, os, browsers, countries, pages, vitals, fresh] = await Promise.all([
    one<any>(`WITH s AS (SELECT session_id, count(*) FILTER (WHERE name='marketing_page_view') pv, min(occurred_at) a, max(occurred_at) b, bool_or(name IN ('marketing_cta_clicked','marketplace_redirect','faq_opened','journey_scrubber_used','scroll_depth_reached') ) engaged
                 FROM ${W} GROUP BY session_id)
              SELECT (SELECT count(DISTINCT anon_id) FROM ${W} AND name='marketing_page_view')::int visitors,
                     (SELECT count(DISTINCT anon_id) FROM ${W} AND name='marketing_page_view' AND NOT EXISTS (SELECT 1 FROM cc_events e2 WHERE e2.anon_id=cc_events.anon_id AND e2.occurred_at < $1))::int new_visitors,
                     count(*)::int sessions, coalesce(sum(pv),0)::int pageviews,
                     round(avg(extract(epoch FROM b - a))::numeric, 1) avg_engagement_s,
                     round(100.0 * count(*) FILTER (WHERE engaged OR pv > 1 OR b - a > interval '10 seconds') / nullif(count(*),0), 1) engagement_rate,
                     round(100.0 * count(*) FILTER (WHERE pv <= 1 AND NOT coalesce(engaged,false) AND b - a <= interval '10 seconds') / nullif(count(*),0), 1) bounce_rate,
                     round(avg(pv)::numeric, 2) pages_per_session FROM s`, p),
    series(`SELECT date_trunc($3, occurred_at) t, count(DISTINCT anon_id)::int v FROM ${W} AND name='marketing_page_view' GROUP BY 1`, r),
    q(`SELECT coalesce(utm_source, CASE WHEN referrer_host IS NULL THEN '(direct)' ELSE referrer_host END) source, coalesce(utm_medium, CASE WHEN referrer_host IS NULL THEN 'none' ELSE 'referral' END) medium, count(DISTINCT session_id)::int sessions FROM ${W} AND name='marketing_page_view' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 15`, p),
    q(`SELECT referrer_host host, count(DISTINCT session_id)::int sessions FROM ${W} AND referrer_host IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, p),
    q(`SELECT page, count(*)::int sessions FROM (SELECT DISTINCT ON (session_id) session_id, page FROM ${W} AND name='marketing_page_view' ORDER BY session_id, occurred_at) x GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, p),
    q(`SELECT page, count(*)::int sessions FROM (SELECT DISTINCT ON (session_id) session_id, page FROM ${W} AND name='marketing_page_view' ORDER BY session_id, occurred_at DESC) x GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, p),
    q(`SELECT coalesce(device,'other') device, count(DISTINCT anon_id)::int visitors FROM ${W} GROUP BY 1 ORDER BY 2 DESC`, p),
    q(`SELECT coalesce(os,'unknown') os, count(DISTINCT anon_id)::int visitors FROM ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, p),
    q(`SELECT coalesce(browser,'unknown') browser, count(DISTINCT anon_id)::int visitors FROM ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, p),
    q(`SELECT coalesce(country,'??') country, count(DISTINCT anon_id)::int visitors FROM ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 25`, p),
    q(`SELECT page, count(*)::int views, count(DISTINCT anon_id)::int visitors FROM ${W} AND name='marketing_page_view' GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, p),
    q(`SELECT props->>'metric' metric, coalesce(device,'other') device, percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'value')::numeric) p75, count(*)::int samples FROM ${W} AND name='web_vitals' AND props ? 'value' GROUP BY 1,2 ORDER BY 1,2`, p),
    freshness('marketing', r.from, r.to),
  ]);
  const ga4 = googleStatus().ga4 === 'configured' ? await ga4Report(r).catch((e) => ({ error: String(e.message ?? e) })) : null;
  return c.json({ summary, trend, sources, referrers, landing, exits, devices, os, browsers, countries, pages, vitals, freshness: fresh, ga4, ga4Status: googleStatus().ga4 });
});

/** Scroll-driven story: per-section reach, dwell time, chapter completion and drop-off. */
analytics.get('/website/sections', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const W = `${EV} AND platform='marketing'`;
  const [sections, depth, chapters, exits, ctas, faqs, scrubber, sessions] = await Promise.all([
    q(`SELECT props->>'section' section, count(DISTINCT session_id)::int sessions, round(avg((props->>'durationMs')::numeric)/1000, 1) avg_seconds
         FROM ${W} AND name='marketing_section_view' AND props ? 'section' GROUP BY 1 ORDER BY 2 DESC`, p),
    q(`SELECT (props->>'depth')::int depth, count(DISTINCT session_id)::int sessions FROM ${W} AND name='scroll_depth_reached' GROUP BY 1 ORDER BY 1`, p),
    q(`SELECT props->>'chapter' chapter, count(DISTINCT session_id)::int sessions FROM ${W} AND name='animation_chapter_completed' GROUP BY 1 ORDER BY 2 DESC`, p),
    q(`SELECT section, count(*)::int sessions FROM (SELECT DISTINCT ON (session_id) session_id, props->>'section' section FROM ${W} AND name='marketing_section_view' ORDER BY session_id, occurred_at DESC) x GROUP BY 1 ORDER BY 2 DESC`, p),
    q(`SELECT props->>'cta' cta, coalesce(props->>'section','') section, coalesce(device,'other') device, count(*)::int clicks, count(DISTINCT session_id)::int sessions FROM ${W} AND name IN ('marketing_cta_clicked','marketplace_redirect','app_download_link_clicked') GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 50`, p),
    q(`SELECT props->>'faq' question, count(*)::int opens FROM ${W} AND name='faq_opened' GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, p),
    one(`SELECT count(*)::int uses, count(DISTINCT session_id)::int sessions FROM ${W} AND name='journey_scrubber_used'`, p),
    one(`SELECT count(DISTINCT session_id)::int n FROM ${W} AND name='marketing_page_view'`, p),
  ]);
  return c.json({ sections, depth, chapters, exits, ctas, faqs, scrubber, sessions: sessions?.n ?? 0 });
});

analytics.get('/website/conversions', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const rows = await q(
    `WITH s AS (SELECT session_id, coalesce(max(device),'other') device FROM cc_events
                 WHERE platform='marketing' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2 AND name='marketing_page_view' GROUP BY 1),
          d AS (SELECT device, count(*)::int n FROM s GROUP BY 1)
     SELECT e.name, coalesce(e.props->>'target', e.props->>'store', e.props->>'form', e.props->>'cta', '') target, s.device,
            count(DISTINCT e.session_id)::int sessions, max(d.n) device_sessions,
            round(100.0 * count(DISTINCT e.session_id) / nullif(max(d.n),0), 2) rate
       FROM cc_events e JOIN s ON s.session_id = e.session_id JOIN d ON d.device = s.device
      WHERE e.platform='marketing' AND NOT e.is_internal AND e.occurred_at >= $1 AND e.occurred_at < $2
        AND e.name IN ('marketplace_redirect','app_download_link_clicked','partnership_form_submitted','contact_form_submitted','marketing_cta_clicked')
      GROUP BY 1,2,3 ORDER BY 4 DESC`,
    p,
  );
  return c.json({ conversions: rows, note: 'App download clicks are link clicks only. Installs come from App Store Connect / Google Play once the apps are published.' });
});

// ───────────── app.roomsir.com ─────────────
analytics.get('/marketplace', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  // Marketplace events come from both the unified schema and the marketplace's own analytics_events table.
  const U = `(SELECT name, coalesce(user_id::text, anon_id) who, user_id, occurred_at at, props FROM cc_events WHERE platform IN ('marketplace','ios','android') AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2
              UNION ALL SELECT CASE name WHEN 'marketplace_visit' THEN 'marketplace_session_started' WHEN 'product_search' THEN 'product_searched' WHEN 'category_view' THEN 'category_viewed'
                   WHEN 'product_view' THEN 'product_viewed' WHEN 'cart_added' THEN 'cart_item_added' ELSE name END, coalesce(user_id::text, anon_id), user_id, created_at, props FROM analytics_events WHERE created_at >= $1 AND created_at < $2) u`;
  const [events, actives, trend, orders, orderTrend, cats, areas] = await Promise.all([
    q(`SELECT name, count(*)::int n, count(DISTINCT who)::int people FROM ${U} GROUP BY 1 ORDER BY 2 DESC`, p),
    one<any>(`SELECT count(DISTINCT who) FILTER (WHERE at >= $2 - interval '1 day')::int dau, count(DISTINCT who) FILTER (WHERE at >= $2 - interval '7 days')::int wau, count(DISTINCT who)::int au,
                     count(DISTINCT who) FILTER (WHERE user_id IS NULL)::int guests FROM ${U}`, p),
    series(`SELECT date_trunc($3, at) t, count(DISTINCT who)::int v FROM ${U} GROUP BY 1`, r),
    one<any>(`SELECT count(*)::int created, count(*) FILTER (WHERE paid_at IS NOT NULL)::int paid, count(*) FILTER (WHERE payment_status='expired')::int abandoned,
                     count(*) FILTER (WHERE payment_status='failed')::int failed,
                     coalesce(avg(total - deposits) FILTER (WHERE paid_at IS NOT NULL),0)::bigint avg_value,
                     (SELECT round(avg(days)::numeric,1) FROM order_items oi JOIN orders o2 ON o2.id=oi.order_id WHERE o2.paid_at >= $1 AND o2.paid_at < $2) avg_days,
                     (SELECT count(*) FROM rental_extensions WHERE created_at >= $1 AND created_at < $2)::int extensions,
                     (SELECT count(*) FROM users WHERE created_at >= $1 AND created_at < $2)::int registrations
                FROM orders WHERE created_at >= $1 AND created_at < $2`, p),
    series(`SELECT date_trunc($3, paid_at) t, count(*)::int v FROM orders WHERE paid_at >= $1 AND paid_at < $2 GROUP BY 1`, r),
    q(`SELECT cat.name, count(DISTINCT oi.order_id)::int bookings, sum(oi.rental_net)::bigint revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN product_categories pc ON pc.product_id=oi.product_id JOIN categories cat ON cat.id=pc.category_id
        WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1 ORDER BY 3 DESC`, p),
    q(`SELECT a.name, a.country_code country, count(*)::int bookings, sum(o.total - o.deposits)::bigint gbv FROM orders o JOIN service_areas a ON a.id=o.service_area_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1,2 ORDER BY 3 DESC`, p),
  ]);
  return c.json({ events, actives, trend, orders, orderTrend, categories: cats, destinations: areas, sources: ['cc_events (unified)', 'analytics_events (marketplace)', 'orders (authoritative)'] });
});

analytics.get('/products', async (c) => {
  const r = rangeFrom(c.req.query());
  const rows = await q(
    `SELECT p.id, p.name, v.name vendor, p.status, p.total_quantity units, p.rating_avg rating, p.rating_count reviews,
        (SELECT count(*) FROM analytics_events e WHERE e.name='product_view' AND e.props->>'productId'=p.id::text AND e.created_at >= $1 AND e.created_at < $2)::int
          + (SELECT count(*) FROM cc_events e WHERE e.name='product_viewed' AND e.entity_id=p.id::text AND e.occurred_at >= $1 AND e.occurred_at < $2)::int views,
        (SELECT count(*) FROM analytics_events e WHERE e.name='favorite_added' AND e.props->>'productId'=p.id::text AND e.created_at >= $1 AND e.created_at < $2)::int favorites,
        (SELECT count(*) FROM analytics_events e WHERE e.name='cart_added' AND e.props->>'productId'=p.id::text AND e.created_at >= $1 AND e.created_at < $2)::int cart_adds,
        b.bookings, b.cancelled, b.gross, b.commission, b.avg_days, b.refunded,
        (SELECT coalesce(sum(r.quantity * (least(r.end_date, ($2::date - 1)) - greatest(r.start_date, $1::date) + 1)),0) FROM inventory_reservations r
           WHERE r.product_id=p.id AND r.status IN ('confirmed','completed') AND r.end_date >= $1::date AND r.start_date < $2::date)::int unit_days_booked,
        (SELECT coalesce(sum(bl.quantity * (least(bl.end_date, ($2::date - 1)) - greatest(bl.start_date, $1::date) + 1)),0) FROM inventory_blocks bl
           WHERE bl.product_id=p.id AND bl.end_date >= $1::date AND bl.start_date < $2::date)::int unit_days_blocked,
        greatest(1, ($2::date - $1::date)) * p.total_quantity AS unit_days_capacity
       FROM products p JOIN vendor_profiles v ON v.id=p.vendor_id
       LEFT JOIN LATERAL (SELECT count(DISTINCT oi.order_id) FILTER (WHERE f.status <> 'cancelled')::int bookings, count(DISTINCT oi.order_id) FILTER (WHERE f.status='cancelled')::int cancelled,
            coalesce(sum(oi.rental_net) FILTER (WHERE f.status <> 'cancelled'),0)::bigint gross,
            coalesce(sum(round(oi.rental_net * f.commission_bps / 10000.0)) FILTER (WHERE f.status <> 'cancelled'),0)::bigint commission,
            round(avg(oi.days)::numeric,1) avg_days, count(DISTINCT oi.order_id) FILTER (WHERE f.refunded_amount > 0)::int refunded
          FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN fulfillments f ON f.id=oi.fulfillment_id WHERE oi.product_id=p.id AND o.paid_at >= $1 AND o.paid_at < $2) b ON true
      WHERE p.status IN ('active','paused')
      ORDER BY b.gross DESC NULLS LAST LIMIT 500`,
    [r.from, r.to],
  );
  return c.json({ products: rows });
});

analytics.get('/demand', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const S = `(SELECT lower(trim(props->>'query')) query, (props->>'resultCount')::int results, props->>'serviceAreaId' area, created_at at FROM analytics_events WHERE name='product_search' AND created_at >= $1 AND created_at < $2
             UNION ALL SELECT lower(trim(props->>'query')), (props->>'resultCount')::int, props->>'serviceAreaId', occurred_at FROM cc_events WHERE name='product_searched' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2) s`;
  const [top, zero, areas, dates, seasonal, unavailable] = await Promise.all([
    q(`SELECT query, count(*)::int searches, round(avg(results),1) avg_results FROM ${S} WHERE query <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT 30`, p),
    q(`SELECT query, count(*)::int searches FROM ${S} WHERE query <> '' AND results = 0 GROUP BY 1 ORDER BY 2 DESC LIMIT 30`, p),
    q(`SELECT coalesce(a.name, '(not set)') destination, count(*)::int searches, count(*) FILTER (WHERE results = 0)::int zero_results FROM ${S} LEFT JOIN service_areas a ON a.id::text = s.area GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, p),
    q(`SELECT to_char(oi.start_date, 'YYYY-MM') AS month, count(*)::int items, sum(oi.quantity)::int units FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.created_at >= $1 AND o.created_at < $2 GROUP BY 1 ORDER BY 1`, p),
    q(`SELECT extract(isodow FROM oi.start_date)::int weekday, count(*)::int items FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1 ORDER BY 1`, p),
    // carts that could not be booked: holds that expired without payment, per product
    q(`SELECT p.name, count(*)::int expired_holds FROM inventory_reservations r JOIN products p ON p.id=r.product_id WHERE r.status='released' AND r.order_id IS NOT NULL AND r.created_at >= $1 AND r.created_at < $2 GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, p),
  ]);
  return c.json({ top, zero, destinations: areas, rentalMonths: dates, weekdays: seasonal, releasedHolds: unavailable });
});

/** Cohorts by first paid order month, using real history only. */
analytics.get('/retention', async (c) => {
  const [cohorts, summary, gaps, byArea] = await Promise.all([
    q(`WITH firsts AS (SELECT user_id, date_trunc('month', min(paid_at)) cohort FROM orders WHERE paid_at IS NOT NULL AND user_id IS NOT NULL GROUP BY 1),
            acts AS (SELECT o.user_id, f.cohort, (extract(year FROM age(date_trunc('month', o.paid_at), f.cohort)) * 12 + extract(month FROM age(date_trunc('month', o.paid_at), f.cohort)))::int m, o.total - o.deposits v
                       FROM orders o JOIN firsts f ON f.user_id=o.user_id WHERE o.paid_at IS NOT NULL)
       SELECT cohort, m, count(DISTINCT user_id)::int customers, sum(v)::bigint revenue FROM acts GROUP BY 1,2 ORDER BY 1,2`),
    one<any>(`WITH c AS (SELECT user_id, count(*) n, sum(total - deposits) v FROM orders WHERE paid_at IS NOT NULL AND user_id IS NOT NULL GROUP BY 1)
       SELECT count(*)::int customers, count(*) FILTER (WHERE n = 1)::int one_time, count(*) FILTER (WHERE n > 1)::int repeat, round(100.0 * count(*) FILTER (WHERE n > 1) / nullif(count(*),0), 1) repeat_rate,
              coalesce(avg(v),0)::bigint avg_value_per_customer FROM c`),
    one<any>(`WITH x AS (SELECT user_id, paid_at, lag(paid_at) OVER (PARTITION BY user_id ORDER BY paid_at) prev FROM orders WHERE paid_at IS NOT NULL AND user_id IS NOT NULL)
       SELECT round(avg(extract(epoch FROM paid_at - prev) / 86400)::numeric, 1) avg_days, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM paid_at - prev) / 86400) median_days, count(*)::int samples FROM x WHERE prev IS NOT NULL`),
    q(`WITH firsts AS (SELECT DISTINCT ON (user_id) user_id, service_area_id FROM orders WHERE paid_at IS NOT NULL AND user_id IS NOT NULL ORDER BY user_id, paid_at),
            c AS (SELECT user_id, count(*) n FROM orders WHERE paid_at IS NOT NULL AND user_id IS NOT NULL GROUP BY 1)
       SELECT a.name destination, count(*)::int customers, count(*) FILTER (WHERE c.n > 1)::int repeat FROM firsts f JOIN c USING (user_id) JOIN service_areas a ON a.id=f.service_area_id GROUP BY 1 ORDER BY 2 DESC`),
  ]);
  const MIN_SAMPLE = 30;
  return c.json({
    cohorts, summary, gaps, byDestination: byArea,
    sampleWarning: (summary?.customers ?? 0) < MIN_SAMPLE ? `Only ${summary?.customers ?? 0} paying customers so far: retention figures are not statistically meaningful yet (we suggest at least ${MIN_SAMPLE}).` : null,
    clvNote: 'Customer value is historical average spend per paying customer, not a prediction.',
  });
});

/**
 * Unified journey: marketing site → marketplace → booking → delivery → completion → repeat.
 * Behavioural stages count distinct visitors (consented only); transactional stages count
 * distinct customers/orders from the database. The two populations are not the same, which
 * the response states explicitly.
 */
analytics.get('/journey', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const filters: string[] = [];
  const params: unknown[] = [...p];
  const device = c.req.query('device');
  const source = c.req.query('source');
  if (device && ['desktop', 'mobile', 'tablet', 'other'].includes(device)) { params.push(device); filters.push(`device = $${params.length}`); }
  if (source) { params.push(source); filters.push(`coalesce(utm_source, referrer_host, '(direct)') = $${params.length}`); }
  const F = filters.length ? ' AND ' + filters.join(' AND ') : '';
  const B = `cc_events WHERE NOT is_internal AND occurred_at >= $1 AND occurred_at < $2${F}`;
  const v = await one<any>(
    `SELECT
       (SELECT count(DISTINCT anon_id) FROM ${B} AND platform='marketing' AND name='marketing_page_view')::int website_visit,
       (SELECT count(DISTINCT anon_id) FROM ${B} AND platform='marketing' AND (name='marketing_section_view' OR (name='scroll_depth_reached' AND (props->>'depth')::int >= 50)))::int section_engaged,
       (SELECT count(DISTINCT anon_id) FROM ${B} AND platform='marketing' AND name='marketplace_redirect')::int cta_click,
       (SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM ${B} AND platform <> 'marketing' AND name='marketplace_session_started')::int
         + ${F ? '0' : `(SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM analytics_events WHERE name='marketplace_visit' AND created_at >= $1 AND created_at < $2)`}::int marketplace_session,
       (SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM ${B} AND name='product_viewed')::int
         + ${F ? '0' : `(SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM analytics_events WHERE name='product_view' AND created_at >= $1 AND created_at < $2)`}::int product_view,
       (SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM ${B} AND name='rental_dates_selected')::int dates_selected,
       (SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM ${B} AND name='cart_item_added')::int
         + ${F ? '0' : `(SELECT count(DISTINCT coalesce(user_id::text, anon_id)) FROM analytics_events WHERE name='cart_added' AND created_at >= $1 AND created_at < $2)`}::int cart_add`,
    params,
  );
  const t = await one<any>(
    `SELECT count(DISTINCT coalesce(user_id::text, customer_email::text))::int checkout,
            count(DISTINCT coalesce(user_id::text, customer_email::text)) FILTER (WHERE paid_at IS NOT NULL)::int payment,
            (SELECT count(DISTINCT coalesce(o.user_id::text, o.customer_email::text)) FROM orders o JOIN fulfillments f ON f.order_id=o.id WHERE o.created_at >= $1 AND o.created_at < $2 AND f.delivered_at IS NOT NULL)::int delivered,
            (SELECT count(DISTINCT coalesce(o.user_id::text, o.customer_email::text)) FROM orders o JOIN fulfillments f ON f.order_id=o.id WHERE o.created_at >= $1 AND o.created_at < $2 AND f.completed_at IS NOT NULL)::int completed,
            (SELECT count(DISTINCT o.user_id) FROM orders o WHERE o.paid_at >= $1 AND o.paid_at < $2 AND o.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM orders e WHERE e.user_id=o.user_id AND e.paid_at < o.paid_at))::int repeat
       FROM orders WHERE created_at >= $1 AND created_at < $2`,
    p,
  );
  const timing = await one<any>(
    `SELECT round(avg(extract(epoch FROM paid_at - created_at)/60)::numeric, 1) checkout_to_payment_min,
            (SELECT round(avg(extract(epoch FROM f.delivered_at - o.paid_at)/3600)::numeric, 1) FROM fulfillments f JOIN orders o ON o.id=f.order_id WHERE o.created_at >= $1 AND o.created_at < $2 AND f.delivered_at IS NOT NULL) payment_to_delivery_h
       FROM orders WHERE created_at >= $1 AND created_at < $2 AND paid_at IS NOT NULL`,
    p,
  );
  const counts: Record<string, number> = { ...v, ...(filters.length ? { checkout: null, payment: null, delivered: null, completed: null, repeat: null } : t) };
  const stages = JOURNEY_STAGES.map((s, i) => {
    const n = counts[s.key] ?? null;
    const prevKey = JOURNEY_STAGES[i - 1]?.key;
    const prev = prevKey ? counts[prevKey] ?? null : null;
    return { ...s, value: n, population: i < 7 ? 'visitors (consented analytics)' : 'customers (orders database)', stepRate: n != null && prev ? Math.min(100, (n / prev) * 100) : null };
  });
  const bySource = await q(
    `SELECT coalesce(utm_source, referrer_host, '(direct)') source, count(DISTINCT anon_id) FILTER (WHERE name='marketing_page_view')::int visitors,
            count(DISTINCT anon_id) FILTER (WHERE name='marketplace_redirect')::int clicked FROM cc_events WHERE platform='marketing' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1 ORDER BY 2 DESC LIMIT 15`,
    p,
  );
  const byDevice = await q(
    `SELECT coalesce(device,'other') device, count(DISTINCT anon_id) FILTER (WHERE name='marketing_page_view')::int visitors, count(DISTINCT anon_id) FILTER (WHERE name='marketplace_redirect')::int clicked
       FROM cc_events WHERE platform='marketing' AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1 ORDER BY 2 DESC`,
    p,
  );
  return c.json({
    stages, timing, bySource, byDevice,
    caveat: 'Stages 1–7 count consented visitors from analytics events; stages 8–12 count customers from the order database, which includes people who declined analytics. Step rates across that boundary can exceed what tracking alone would suggest and are capped at 100%.' + (filters.length ? ' Device/source filters apply to behavioural stages only.' : ''),
  });
});

analytics.get('/geo', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const [visitors, bookings, hotels] = await Promise.all([
    q(`SELECT coalesce(country,'??') country, platform, count(DISTINCT anon_id)::int visitors FROM cc_events WHERE NOT is_internal AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1,2 ORDER BY 3 DESC`, p),
    q(`SELECT a.name city, a.country_code country, a.center_lat lat, a.center_lng lng, count(*)::int bookings, sum(o.total - o.deposits)::bigint gbv, sum(o.platform_revenue)::bigint revenue
         FROM orders o JOIN service_areas a ON a.id=o.service_area_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1,2,3,4 ORDER BY 5 DESC`, p),
    q(`SELECT coalesce(h.name, o.accommodation_name, '(address)') accommodation, a.name city, h.is_partner partner, count(*)::int bookings, sum(o.total - o.deposits)::bigint gbv
         FROM orders o JOIN service_areas a ON a.id=o.service_area_id LEFT JOIN hotels h ON h.id=o.hotel_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 30`, p),
  ]);
  return c.json({ visitors, bookings, hotels, precision: 'Country-level for visitors (from the CDN country header). City-level for bookings (service area of the order).' });
});

/** Attribution: last-touch from the order's linked visitor, first-touch from the identity link. */
analytics.get('/campaigns', async (c) => {
  const r = rangeFrom(c.req.query());
  const p = [r.from, r.to];
  const rows = await q(
    `WITH cps AS (SELECT * FROM cc_campaigns),
     spend AS (SELECT campaign_id, sum(spend)::bigint spend, sum(impressions)::bigint impressions, sum(clicks)::bigint clicks FROM cc_campaign_metrics WHERE day >= $1::date AND day < $2::date GROUP BY 1),
     visits AS (SELECT utm_campaign, count(DISTINCT anon_id)::int visitors, count(DISTINCT anon_id) FILTER (WHERE platform <> 'marketing')::int marketplace_visitors
                  FROM cc_events WHERE utm_campaign IS NOT NULL AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1),
     regs AS (SELECT l.first_touch->>'utm_campaign' utm_campaign, count(DISTINCT u.id)::int registrations FROM cc_identity_links l JOIN users u ON u.id=l.user_id WHERE u.created_at >= $1 AND u.created_at < $2 GROUP BY 1),
     conv AS (SELECT l.first_touch->>'utm_campaign' utm_campaign, count(DISTINCT o.id)::int bookings, count(DISTINCT o.user_id)::int customers, sum(o.total - o.deposits)::bigint gbv, sum(o.platform_revenue)::bigint revenue
                FROM orders o JOIN cc_identity_links l ON l.user_id=o.user_id WHERE o.paid_at >= $1 AND o.paid_at < $2 GROUP BY 1)
     SELECT cps.id, cps.name, cps.channel, cps.status, cps.utm_campaign, coalesce(s.spend,0)::bigint spend, s.impressions, s.clicks,
            coalesce(v.visitors,0) visitors, coalesce(v.marketplace_visitors,0) marketplace_visitors, coalesce(rg.registrations,0) registrations,
            coalesce(cv.bookings,0) bookings, coalesce(cv.customers,0) customers, coalesce(cv.gbv,0)::bigint attributed_gbv, coalesce(cv.revenue,0)::bigint attributed_revenue
       FROM cps LEFT JOIN spend s ON s.campaign_id=cps.id LEFT JOIN visits v ON v.utm_campaign=cps.utm_campaign LEFT JOIN regs rg ON rg.utm_campaign=cps.utm_campaign LEFT JOIN conv cv ON cv.utm_campaign=cps.utm_campaign
      ORDER BY spend DESC, visitors DESC`,
    p,
  );
  const untracked = await q(
    `SELECT utm_campaign, utm_source, utm_medium, count(DISTINCT anon_id)::int visitors FROM cc_events WHERE utm_campaign IS NOT NULL AND NOT is_internal AND occurred_at >= $1 AND occurred_at < $2
        AND utm_campaign NOT IN (SELECT utm_campaign FROM cc_campaigns WHERE utm_campaign IS NOT NULL) GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 20`,
    p,
  );
  return c.json({
    campaigns: rows.map((x: any) => ({
      ...x,
      ctr: x.impressions ? (x.clicks / x.impressions) * 100 : null,
      cpc: x.clicks ? Math.round(x.spend / x.clicks) : null,
      cac: x.customers ? Math.round(x.spend / x.customers) : null,
      roas_revenue: x.spend ? x.attributed_revenue / x.spend : null,
      roas_gbv: x.spend ? x.attributed_gbv / x.spend : null,
      profit: x.spend || x.attributed_revenue ? x.attributed_revenue - x.spend : null,
    })),
    untracked,
    model: 'First-touch: the utm_campaign stored when an anonymous visitor was linked to an account. ROAS (revenue) uses Roomsir commission; ROAS (GBV) uses customer spend, most of which goes to vendors.',
  });
});

analytics.get('/seo', async (c) => {
  const r = rangeFrom(c.req.query());
  const st = googleStatus();
  const data = st.searchConsole === 'configured' ? await searchConsoleReport(r).catch((e) => ({ error: String(e.message ?? e) })) : null;
  return c.json({ status: st.searchConsole, data });
});

analytics.get('/native', async (c) => {
  const r = rangeFrom(c.req.query());
  const n = await one<any>(`SELECT count(*)::int events FROM cc_events WHERE platform IN ('ios','android') AND occurred_at >= $1 AND occurred_at < $2`, [r.from, r.to]);
  const rows = n?.events
    ? await q(`SELECT platform, app_version, count(DISTINCT anon_id)::int devices, count(DISTINCT session_id)::int sessions, count(*) FILTER (WHERE name='app_crash')::int crashes FROM cc_events WHERE platform IN ('ios','android') AND occurred_at >= $1 AND occurred_at < $2 GROUP BY 1,2 ORDER BY 3 DESC`, [r.from, r.to])
    : [];
  return c.json({ events: n?.events ?? 0, versions: rows, appStoreConnect: 'not_configured', googlePlay: 'not_configured', note: 'No native Roomsir apps are published yet. Store reporting connects once the apps exist and API credentials are added.' });
});

/** Live activity: merged feed of real events, newest first. Freshness is that of each source. */
analytics.get('/activity', async (c) => {
  const types = (c.req.query('types') ?? '').split(',').filter(Boolean);
  const since = c.req.query('since');
  const rows = await q(
    `SELECT * FROM (
       SELECT 'order_paid' type, 'marketplace' platform, paid_at at, number || ' · ' || to_char((total)/100.0, 'FM999990.00') || ' ' || currency title, id::text ref, 'orders' source FROM orders WHERE paid_at IS NOT NULL
       UNION ALL SELECT 'payment_failed', 'marketplace', updated_at, number || ' payment failed', id::text, 'orders' FROM orders WHERE payment_status='failed'
       UNION ALL SELECT 'order_status', 'marketplace', e.created_at, o.number || ': ' || coalesce(e.from_status,'—') || ' → ' || e.to_status, o.id::text, 'order_events' FROM order_events e JOIN orders o ON o.id=e.order_id WHERE e.kind='status'
       UNION ALL SELECT 'customer_registered', 'marketplace', created_at, 'New account', id::text, 'users' FROM users WHERE deleted_at IS NULL
       UNION ALL SELECT 'vendor_application', 'marketplace', submitted_at, 'Vendor application: ' || name, id::text, 'vendor_profiles' FROM vendor_profiles WHERE submitted_at IS NOT NULL
       UNION ALL SELECT 'product_published', 'marketplace', published_at, 'Published: ' || name, id::text, 'products' FROM products WHERE published_at IS NOT NULL
       UNION ALL SELECT 'refund', 'marketplace', r.created_at, 'Refund ' || to_char(r.amount/100.0, 'FM999990.00') || ' on ' || o.number || ' (' || r.status || ')', o.id::text, 'refunds' FROM refunds r JOIN orders o ON o.id=r.order_id
       UNION ALL SELECT 'support_request', 'marketplace', created_at, 'Support: ' || subject, id::text, 'support_tickets' FROM support_tickets
       UNION ALL SELECT 'dispute', 'marketplace', created_at, 'Dispute opened (' || kind || ')', order_id::text, 'disputes' FROM disputes
       UNION ALL SELECT 'inquiry', source, created_at, 'Inquiry: ' || kind || ' from ' || coalesce(company, 'visitor'), id::text, 'cc_inquiries' FROM cc_inquiries
       UNION ALL SELECT 'behaviour', platform, occurred_at, name || coalesce(' · ' || page, ''), NULL, 'cc_events' FROM cc_events WHERE NOT is_internal AND name IN ('marketing_page_view','marketplace_redirect','marketplace_session_started','product_viewed','cart_item_added','app_download_link_clicked')
       UNION ALL SELECT 'behaviour', 'marketplace', created_at, name, NULL, 'analytics_events' FROM analytics_events WHERE name IN ('marketplace_visit','product_view','cart_added','favorite_added')
     ) x WHERE at IS NOT NULL ${types.length ? 'AND type = ANY($1)' : 'AND $1::text[] IS NOT NULL'} ${since ? 'AND at > $2' : ''}
     ORDER BY at DESC LIMIT 150`,
    since ? [types, since] : [types],
  );
  return c.json({ events: rows, freshness: 'Transactions appear as soon as they are written to the database. Behavioural events arrive when the visitor’s browser sends them (consented visitors only). Refreshed every 15 s.' });
});
