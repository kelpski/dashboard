-- Control Center sample data for the GitHub Pages demo. Clearly fictional: example.com addresses, demo names.
-- Applied once when the demo snapshot is built (scripts/build-demo-data.sh); timestamps are relative to that moment.

-- Team. Nobody can sign in with these: the demo signs every visitor in as the demo owner.
INSERT INTO cc_admins(id, email, full_name, role, status, password_hash, mfa_enabled_at, last_login_at, created_at) VALUES
  ('00000000-0000-4000-a000-000000000001', 'demo.owner@example.com', 'Demo Owner', 'owner', 'active', 'scrypt$16384$ZGVtbw==$ZGVtbw==', now() - interval '120 days', now() - interval '2 hours', now() - interval '130 days'),
  ('00000000-0000-4000-a000-000000000002', 'elina.ops@example.com', 'Elīna Kalniņa', 'operations_manager', 'active', 'scrypt$16384$ZGVtbw==$ZGVtbw==', now() - interval '100 days', now() - interval '5 hours', now() - interval '110 days'),
  ('00000000-0000-4000-a000-000000000003', 'joao.finance@example.com', 'João Ferreira', 'finance_manager', 'active', 'scrypt$16384$ZGVtbw==$ZGVtbw==', now() - interval '90 days', now() - interval '1 day', now() - interval '95 days'),
  ('00000000-0000-4000-a000-000000000004', 'marta.marketing@example.com', 'Marta Puig', 'marketing_manager', 'active', 'scrypt$16384$ZGVtbw==$ZGVtbw==', now() - interval '60 days', now() - interval '3 days', now() - interval '62 days'),
  ('00000000-0000-4000-a000-000000000005', 'sam.support@example.com', 'Sam Novak', 'customer_support', 'active', 'scrypt$16384$ZGVtbw==$ZGVtbw==', now() - interval '45 days', now() - interval '20 hours', now() - interval '46 days'),
  ('00000000-0000-4000-a000-000000000006', 'dev@example.com', 'Kai Weber', 'developer', 'invited', NULL, NULL, NULL, now() - interval '2 days');

INSERT INTO cc_login_events(admin_id, email, outcome, ip, user_agent, created_at)
SELECT '00000000-0000-4000-a000-000000000001', 'demo.owner@example.com', CASE WHEN i % 11 = 0 THEN 'bad_password' ELSE 'success' END,
       '192.0.2.' || (10 + i % 40), 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Safari/605.1.15', now() - make_interval(hours => i * 7)
FROM generate_series(1, 30) i;

-- Expenses (cents). Monthly recurring plus one-offs over four months.
INSERT INTO cc_expenses(category, description, supplier, amount, incurred_on, is_recurring, created_by)
SELECT c, d, s, amt, (date_trunc('month', now()) - make_interval(months => m))::date + dd, rec, '00000000-0000-4000-a000-000000000003'
FROM generate_series(0, 4) m, (VALUES
  ('hosting', 'API and worker hosting', 'Render', 4900, 1, true),
  ('database', 'Managed PostgreSQL', 'Neon', 6900, 1, true),
  ('software', 'Email delivery', 'Resend', 2000, 2, true),
  ('software', 'Design and docs tools', 'Figma', 4500, 3, true),
  ('operations', 'Delivery van fuel and parking', 'Circle K', 21000, 14, true),
  ('customer_support', 'Part-time support (contractor)', 'Freelancer', 60000, 28, true),
  ('operations', 'Equipment cleaning and repairs', 'Local supplier', 15500, 20, true)
) v(c, d, s, amt, dd, rec)
WHERE (date_trunc('month', now()) - make_interval(months => m))::date + dd <= current_date;
INSERT INTO cc_expenses(category, description, supplier, amount, incurred_on, created_by) VALUES
  ('operations', 'Two additional e-bikes for Riga', 'VeloRiga', 178000, current_date - 74, '00000000-0000-4000-a000-000000000003'),
  ('other', 'Insurance for rental equipment (quarter)', 'BTA', 42000, current_date - 61, '00000000-0000-4000-a000-000000000003'),
  ('marketing', 'Printed QR cards for partner hotels', 'Drukātava', 18500, current_date - 48, '00000000-0000-4000-a000-000000000004');

-- Campaigns with daily spend and clicks; spend also recorded as a marketing expense per month.
INSERT INTO cc_campaigns(id, name, channel, utm_source, utm_medium, utm_campaign, starts_on, ends_on, status, notes, created_by) VALUES
  ('00000000-0000-4000-b000-000000000001', 'Google Search — Riga travel gear', 'google_ads', 'google', 'cpc', 'riga-search', current_date - 90, NULL, 'active', 'Exact and phrase match on rental keywords.', '00000000-0000-4000-a000-000000000004'),
  ('00000000-0000-4000-b000-000000000002', 'Instagram — Lisbon summer reels', 'meta', 'instagram', 'paid_social', 'lisbon-summer', current_date - 70, current_date - 20, 'ended', NULL, '00000000-0000-4000-a000-000000000004'),
  ('00000000-0000-4000-b000-000000000003', 'Hotel partner QR cards', 'partner', 'hotel_qr', 'offline', 'hotel-qr', current_date - 48, NULL, 'active', 'Cards at reception in partner hotels.', '00000000-0000-4000-a000-000000000004'),
  ('00000000-0000-4000-b000-000000000004', 'Monthly newsletter', 'newsletter', 'newsletter', 'email', 'monthly-news', current_date - 100, NULL, 'active', NULL, '00000000-0000-4000-a000-000000000004'),
  ('00000000-0000-4000-b000-000000000005', 'Barcelona winter push', 'meta', 'facebook', 'paid_social', 'bcn-winter', current_date + 5, current_date + 40, 'planned', 'Waiting for creative.', '00000000-0000-4000-a000-000000000004');
INSERT INTO cc_campaign_metrics(campaign_id, day, spend, impressions, clicks)
SELECT c.id, d::date,
       CASE c.utm_campaign WHEN 'riga-search' THEN 900 + (abs(hashtext(d::text)) % 900) WHEN 'lisbon-summer' THEN 1500 + (abs(hashtext(d::text || 'l')) % 1200) ELSE 0 END,
       CASE c.utm_campaign WHEN 'riga-search' THEN 700 + (abs(hashtext(d::text)) % 500) WHEN 'lisbon-summer' THEN 5000 + (abs(hashtext(d::text || 'l')) % 3000) ELSE NULL END,
       CASE c.utm_campaign WHEN 'riga-search' THEN 25 + (abs(hashtext(d::text)) % 30) WHEN 'lisbon-summer' THEN 40 + (abs(hashtext(d::text || 'l')) % 60) ELSE NULL END
FROM cc_campaigns c, generate_series(c.starts_on, least(coalesce(c.ends_on, current_date - 1), current_date - 1), interval '1 day') d
WHERE c.utm_campaign IN ('riga-search', 'lisbon-summer');
INSERT INTO cc_expenses(category, description, supplier, amount, incurred_on, campaign_id, created_by)
SELECT 'marketing', 'Ad spend — ' || c.name, CASE c.channel WHEN 'google_ads' THEN 'Google' ELSE 'Meta' END, sum(m.spend), max(m.day), c.id, '00000000-0000-4000-a000-000000000004'
FROM cc_campaign_metrics m JOIN cc_campaigns c ON c.id = m.campaign_id GROUP BY c.id, c.name, c.channel, date_trunc('month', m.day);

-- Inbox and hotel partnership pipeline.
INSERT INTO cc_inquiries(id, kind, source, name, email, company, subject, message, status, assigned_to, consent, created_at, updated_at) VALUES
  ('00000000-0000-4000-c000-000000000001', 'hotel_partnership', 'marketing', 'Ilze Ozola', 'ilze@example.com', 'Hotel Jūrmala Bay', 'Partnership for our guests', 'We have 80 rooms and guests often ask for bikes and strollers. How does the partnership work?', 'in_progress', '00000000-0000-4000-a000-000000000002', '{"privacyNotice": true}', now() - interval '9 days', now() - interval '6 days'),
  ('00000000-0000-4000-c000-000000000002', 'vendor_partnership', 'marketing', 'Ricardo Lopes', 'ricardo@example.com', 'Lisboa Gear Lda', 'Listing our cameras', 'We rent cameras and drones in Lisbon and would like to list them on Roomsir.', 'new', NULL, '{"privacyNotice": true}', now() - interval '2 days', now() - interval '2 days'),
  ('00000000-0000-4000-c000-000000000003', 'general', 'marketing', 'Hannah Weber', 'hannah.w@example.com', NULL, 'Delivery to Airbnb?', 'Do you deliver to private apartments or only hotels?', 'resolved', '00000000-0000-4000-a000-000000000005', '{"privacyNotice": true}', now() - interval '21 days', now() - interval '20 days'),
  ('00000000-0000-4000-c000-000000000004', 'hotel_partnership', 'marketing', 'Marc Soler', 'marc@example.com', 'Casa Gràcia Suites', 'QR cards in rooms', 'Interested in the QR card programme for our 24 suites in Barcelona.', 'new', NULL, '{"privacyNotice": true}', now() - interval '20 hours', now() - interval '20 hours'),
  ('00000000-0000-4000-c000-000000000005', 'feedback', 'marketplace', 'Oliver Brown', 'oliver.b@example.com', NULL, 'Great service', 'The projector made our family movie night. Thank you!', 'archived', NULL, '{"privacyNotice": true}', now() - interval '33 days', now() - interval '30 days'),
  ('00000000-0000-4000-c000-000000000006', 'business', 'marketing', 'Agnese Liepa', 'agnese@example.com', 'Baltic Events', 'Corporate event rental', 'We need 12 monitors and 4 projectors for a conference in Riga next month.', 'waiting', '00000000-0000-4000-a000-000000000002', '{"privacyNotice": true}', now() - interval '4 days', now() - interval '3 days');
INSERT INTO cc_hotel_pipeline(name, city, country_code, contact_name, contact_email, stage, owner_id, inquiry_id, notes, created_at, updated_at) VALUES
  ('Hotel Jūrmala Bay', 'Jūrmala', 'LV', 'Ilze Ozola', 'ilze@example.com', 'negotiating', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', 'Wants revenue share on bookings from their guests.', now() - interval '9 days', now() - interval '6 days'),
  ('Casa Gràcia Suites', 'Barcelona', 'ES', 'Marc Soler', 'marc@example.com', 'lead', NULL, '00000000-0000-4000-c000-000000000004', NULL, now() - interval '20 hours', now() - interval '20 hours'),
  ('Alfama River Lofts', 'Lisbon', 'PT', 'Beatriz Costa', 'beatriz@example.com', 'contacted', '00000000-0000-4000-a000-000000000004', NULL, 'Sent deck; follow up next week.', now() - interval '15 days', now() - interval '8 days'),
  ('Old Riga Boutique', 'Riga', 'LV', 'Andris Bērziņš', 'andris@example.com', 'signed', '00000000-0000-4000-a000-000000000002', NULL, 'QR cards placed in all 30 rooms.', now() - interval '80 days', now() - interval '50 days'),
  ('Sants Business Hotel', 'Barcelona', 'ES', NULL, NULL, 'lost', '00000000-0000-4000-a000-000000000004', NULL, 'Already partnered with a competitor.', now() - interval '40 days', now() - interval '35 days');

INSERT INTO cc_privacy_requests(email, kind, status, received_at, due_at, completed_at, handled_by, notes) VALUES
  ('former.customer@example.com', 'deletion', 'completed', now() - interval '25 days', now() + interval '5 days', now() - interval '22 days', '00000000-0000-4000-a000-000000000005', 'Account deleted; orders kept anonymised for accounting.'),
  ('data.request@example.com', 'export', 'in_progress', now() - interval '3 days', now() + interval '27 days', NULL, '00000000-0000-4000-a000-000000000005', NULL);

-- Published website content.
INSERT INTO cc_content(key, site, label, draft, published, draft_updated_by, draft_updated_at, published_version, published_by, published_at) VALUES
  ('marketing.hero', 'marketing', 'Homepage hero', '{"headline":"Everything for your stay, delivered to your door","subline":"Rent cameras, bikes, strollers and more in Riga, Lisbon and Barcelona. Delivered to your hotel, collected when you leave.","ctaLabel":"Open Roomsir"}', '{"headline":"Everything for your stay, delivered to your door","subline":"Rent cameras, bikes, strollers and more in Riga, Lisbon and Barcelona. Delivered to your hotel, collected when you leave.","ctaLabel":"Open Roomsir"}', '00000000-0000-4000-a000-000000000004', now() - interval '12 days', 2, '00000000-0000-4000-a000-000000000004', now() - interval '12 days'),
  ('marketing.faq', 'marketing', 'FAQ', '{"items":[{"q":"Where do you deliver?","a":"To hotels, apartments and hostels in Riga, Lisbon and Barcelona."},{"q":"Is there a deposit?","a":"Yes. It is refunded automatically after the item is collected."},{"q":"Can I extend my rental?","a":"Yes, from your booking page, if the item is still available."}]}', '{"items":[{"q":"Where do you deliver?","a":"To hotels, apartments and hostels in Riga, Lisbon and Barcelona."},{"q":"Is there a deposit?","a":"Yes. It is refunded automatically after the item is collected."}]}', '00000000-0000-4000-a000-000000000004', now() - interval '1 day', 1, '00000000-0000-4000-a000-000000000004', now() - interval '30 days'),
  ('marketplace.announcement', 'marketplace', 'Marketplace notice', '{"enabled":false,"text":"","tone":"info"}', NULL, '00000000-0000-4000-a000-000000000001', now() - interval '40 days', 0, NULL, NULL);
INSERT INTO cc_content_versions(key, version, data, published_by, created_at)
SELECT 'marketing.hero', 1, '{"headline":"Travel light. Rent the rest.","subline":"Delivered to your hotel in Riga.","ctaLabel":"Browse rentals"}', '00000000-0000-4000-a000-000000000004', now() - interval '90 days'
UNION ALL SELECT 'marketing.hero', 2, published, published_by, published_at FROM cc_content WHERE key='marketing.hero'
UNION ALL SELECT 'marketing.faq', 1, published, published_by, published_at FROM cc_content WHERE key='marketing.faq';

INSERT INTO cc_settings(key, value, version, updated_by, updated_at) VALUES
  ('commission.default_bps', '1500', 1, '00000000-0000-4000-a000-000000000001', now() - interval '100 days'),
  ('notifications.ops_email', '"ops@example.com"', 1, '00000000-0000-4000-a000-000000000001', now() - interval '90 days'),
  ('backups.policy', '{"provider":"Neon","frequency":"Daily snapshots + point-in-time recovery","retentionDays":7,"pointInTimeRecovery":true,"notes":"Encryption key stored separately in the password manager."}', 1, '00000000-0000-4000-a000-000000000001', now() - interval '60 days');
INSERT INTO cc_setting_versions(key, version, value, changed_by, reason, created_at)
SELECT key, version, value, updated_by, 'Initial configuration', updated_at FROM cc_settings;

-- Health history for the parts that are checked in the demo.
INSERT INTO cc_health_checks(service, status, response_ms, checked_at)
SELECT s, CASE WHEN s = 'admin' AND i = 300 THEN 'degraded' ELSE 'operational' END, CASE s WHEN 'database' THEN 2 + i % 4 ELSE 40 + (i * 7) % 60 END, now() - make_interval(mins => i * 30)
FROM unnest(ARRAY['database', 'admin']) s, generate_series(0, 336) i;
INSERT INTO cc_health_checks(service, status, detail, checked_at)
SELECT 'workflows', 'operational', 'Last job 1 min ago; 0 overdue', now() - make_interval(mins => i * 30) FROM generate_series(0, 336) i;

-- Assignments, notes and an audit trail.
INSERT INTO cc_case_meta(entity, entity_id, assigned_to, priority)
SELECT 'dispute', id, '00000000-0000-4000-a000-000000000002', CASE WHEN row_number() OVER () = 1 THEN 'high' ELSE 'normal' END FROM disputes WHERE status IN ('open', 'under_review') LIMIT 3;
INSERT INTO cc_notes(entity, entity_id, admin_id, body, created_at)
SELECT 'dispute', id::text, '00000000-0000-4000-a000-000000000002', 'Asked the vendor for photos from collection. Will decide on the deposit once they arrive.', created_at + interval '3 hours' FROM disputes LIMIT 2;
INSERT INTO cc_audit_log(admin_id, admin_email, admin_role, action, entity, entity_id, before, after, reason, ip, user_agent, created_at) VALUES
  ('00000000-0000-4000-a000-000000000001', 'demo.owner@example.com', 'owner', 'team.invited', 'admin', '00000000-0000-4000-a000-000000000006', NULL, '{"role":"developer"}', NULL, '192.0.2.10', 'Safari', now() - interval '2 days'),
  ('00000000-0000-4000-a000-000000000004', 'marta.marketing@example.com', 'marketing_manager', 'content.published', 'cc_content', 'marketing.hero', NULL, '{"version":2}', NULL, '192.0.2.33', 'Chrome', now() - interval '12 days'),
  ('00000000-0000-4000-a000-000000000001', 'demo.owner@example.com', 'owner', 'settings.changed', 'cc_settings', 'backups.policy', NULL, '{"provider":"Neon"}', 'Documented backup policy', '192.0.2.10', 'Safari', now() - interval '60 days'),
  ('00000000-0000-4000-a000-000000000001', 'demo.owner@example.com', 'owner', 'backup.verified', 'system', 'backups', NULL, '{"recoveryPoint":"Restore drill","restoredTo":"staging","notes":"Restored into staging; figures matched production."}', NULL, '192.0.2.10', 'Safari', now() - interval '18 days'),
  ('00000000-0000-4000-a000-000000000003', 'joao.finance@example.com', 'finance_manager', 'expense.created', 'cc_expenses', 'insurance', NULL, '{"amount":42000}', NULL, '192.0.2.51', 'Firefox', now() - interval '61 days');
