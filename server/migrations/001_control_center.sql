-- Roomsir Control Center schema.
--
-- Additive only: these tables live next to the marketplace's core schema in
-- the same PostgreSQL database (the single source of truth). Every table is
-- prefixed cc_ and no marketplace table is altered, so the marketplace API
-- keeps working unchanged. Applied by server/src/migrate.ts and tracked in
-- cc_schema_migrations (separate from the marketplace's schema_migrations).
-- Money columns are integer minor units, as in the core schema.

-- ───────────────────────── administrators ─────────────────────────
-- Administrators are separate from marketplace accounts: no public sign-up,
-- invitation only, mandatory TOTP MFA, their own sessions and cookie.
CREATE TABLE cc_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  full_name text NOT NULL,
  password_hash text,
  role text NOT NULL CHECK (role IN ('owner','super_admin','admin','finance_manager','operations_manager','marketing_manager','vendor_manager','customer_support','developer','analyst')),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended')),
  mfa_secret_enc text,          -- AES-256-GCM encrypted TOTP secret (CC_ENCRYPTION_KEY)
  mfa_enabled_at timestamptz,
  mfa_recovery_hashes text[] NOT NULL DEFAULT '{}',
  mfa_last_step bigint,         -- last accepted TOTP time step (replay protection)
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  password_changed_at timestamptz,
  created_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER cc_admins_updated BEFORE UPDATE ON cc_admins FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE cc_admin_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES cc_admins(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('invite','reset_password')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cc_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES cc_admins(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  mfa_verified_at timestamptz,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  idle_expires_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_reason text
);
CREATE INDEX cc_sessions_admin_idx ON cc_sessions(admin_id);

CREATE TABLE cc_login_events (
  id bigserial PRIMARY KEY,
  admin_id uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  email citext,
  outcome text NOT NULL,        -- success, bad_password, mfa_failed, locked, suspended, mfa_success, logout
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cc_login_events_admin_idx ON cc_login_events(admin_id, created_at DESC);

CREATE TABLE cc_preferences (
  admin_id uuid PRIMARY KEY REFERENCES cc_admins(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── audit (append-only) ─────────────────────────
CREATE TABLE cc_audit_log (
  id bigserial PRIMARY KEY,
  admin_id uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  admin_email citext,
  admin_role text,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  before jsonb,
  after jsonb,
  reason text,
  ip text,
  user_agent text,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cc_audit_entity_idx ON cc_audit_log(entity, entity_id, created_at DESC);
CREATE INDEX cc_audit_created_idx ON cc_audit_log(created_at DESC);

CREATE OR REPLACE FUNCTION cc_audit_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'cc_audit_log is append-only'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER cc_audit_no_update BEFORE UPDATE OR DELETE ON cc_audit_log FOR EACH ROW EXECUTE FUNCTION cc_audit_immutable();
CREATE TRIGGER cc_audit_no_truncate BEFORE TRUNCATE ON cc_audit_log EXECUTE FUNCTION cc_audit_immutable();

-- ───────────────────────── settings & flags ─────────────────────────
CREATE TABLE cc_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  version int NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cc_setting_versions (
  id bigserial PRIMARY KEY,
  key text NOT NULL,
  version int NOT NULL,
  value jsonb NOT NULL,
  changed_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, version)
);

CREATE TABLE cc_feature_flags (
  key text NOT NULL,
  environment text NOT NULL CHECK (environment IN ('development','staging','production')),
  enabled boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, environment)
);

-- ───────────────────────── finance & marketing ─────────────────────────
CREATE TABLE cc_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('hosting','database','software','marketing','payment_processing','customer_support','operations','other')),
  description text NOT NULL,
  supplier text,
  amount bigint NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'EUR',
  incurred_on date NOT NULL,
  campaign_id uuid,
  is_recurring boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  void_reason text
);
CREATE INDEX cc_expenses_date_idx ON cc_expenses(incurred_on) WHERE voided_at IS NULL;

CREATE TABLE cc_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  channel text NOT NULL,          -- google_ads, meta, newsletter, partner, organic_social, other
  utm_source text,
  utm_medium text,
  utm_campaign text UNIQUE,
  starts_on date,
  ends_on date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('planned','active','paused','ended')),
  notes text,
  created_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Daily spend and delivery metrics, entered manually or synced from an ad platform.
CREATE TABLE cc_campaign_metrics (
  campaign_id uuid NOT NULL REFERENCES cc_campaigns(id) ON DELETE CASCADE,
  day date NOT NULL,
  spend bigint NOT NULL DEFAULT 0 CHECK (spend >= 0),
  impressions int,
  clicks int,
  source text NOT NULL DEFAULT 'manual',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, day)
);
ALTER TABLE cc_expenses ADD CONSTRAINT cc_expenses_campaign_fk FOREIGN KEY (campaign_id) REFERENCES cc_campaigns(id) ON DELETE SET NULL;

-- ───────────────────────── inbox, cases, notes ─────────────────────────
CREATE TABLE cc_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('general','hotel_partnership','vendor_partnership','support','feedback','business')),
  source text NOT NULL CHECK (source IN ('marketing','marketplace','manual','email')),
  name text NOT NULL,
  email citext NOT NULL,
  company text,
  phone text,
  subject text,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','waiting','resolved','archived')),
  assigned_to uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  consent jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER cc_inquiries_updated BEFORE UPDATE ON cc_inquiries FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX cc_inquiries_status_idx ON cc_inquiries(status, created_at DESC);

-- Assignment & priority for marketplace cases (disputes, support tickets) without touching their tables.
CREATE TABLE cc_case_meta (
  entity text NOT NULL CHECK (entity IN ('dispute','support_ticket','vendor_application','order')),
  entity_id uuid NOT NULL,
  assigned_to uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity, entity_id)
);

-- Internal notes on any record. Never shown to customers or vendors.
CREATE TABLE cc_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity text NOT NULL,
  entity_id text NOT NULL,
  admin_id uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cc_notes_entity_idx ON cc_notes(entity, entity_id, created_at DESC);

CREATE TABLE cc_hotel_pipeline (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid REFERENCES hotels(id) ON DELETE SET NULL,
  name text NOT NULL,
  city text NOT NULL,
  country_code char(2),
  contact_name text,
  contact_email citext,
  stage text NOT NULL DEFAULT 'lead' CHECK (stage IN ('lead','contacted','negotiating','signed','lost')),
  owner_id uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  inquiry_id uuid REFERENCES cc_inquiries(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER cc_hotel_pipeline_updated BEFORE UPDATE ON cc_hotel_pipeline FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE cc_privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  email citext NOT NULL,
  kind text NOT NULL CHECK (kind IN ('access','export','deletion','rectification','restriction','objection')),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','verifying','in_progress','completed','rejected')),
  received_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  completed_at timestamptz,
  handled_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  notes text
);

-- ───────────────────────── content ─────────────────────────
-- Structured, schema-validated content for roomsir.com and the marketplace.
-- Values are plain text / URLs (never HTML or scripts); public apps read
-- the published value through GET /api/public/content.
CREATE TABLE cc_content (
  key text PRIMARY KEY,
  site text NOT NULL CHECK (site IN ('marketing','marketplace')),
  label text NOT NULL,
  draft jsonb NOT NULL,
  published jsonb,
  draft_updated_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  draft_updated_at timestamptz NOT NULL DEFAULT now(),
  published_version int NOT NULL DEFAULT 0,
  published_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  published_at timestamptz
);
CREATE TABLE cc_content_versions (
  key text NOT NULL REFERENCES cc_content(key) ON DELETE CASCADE,
  version int NOT NULL,
  data jsonb NOT NULL,
  published_by uuid REFERENCES cc_admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, version)
);

-- ───────────────────────── analytics (unified schema) ─────────────────────────
-- High-volume behavioural events from roomsir.com, app.roomsir.com and future
-- native apps. Kept apart from transactional tables; reporting reads the
-- daily rollup where possible.
CREATE TABLE cc_events (
  id bigserial PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,                -- client-generated; dedupes retries
  name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('marketing','marketplace','ios','android','backend')),
  environment text NOT NULL DEFAULT 'production',
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  app_version text,
  session_id text,
  anon_id text,
  user_id uuid,
  page text,
  entity_type text,
  entity_id text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  referrer_host text,
  first_touch jsonb,
  country char(2),
  device text CHECK (device IN ('desktop','mobile','tablet','other')),
  os text,
  browser text,
  consent text NOT NULL DEFAULT 'analytics',
  is_internal boolean NOT NULL DEFAULT false,
  props jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX cc_events_name_time_idx ON cc_events(name, occurred_at);
CREATE INDEX cc_events_platform_time_idx ON cc_events(platform, occurred_at);
CREATE INDEX cc_events_anon_idx ON cc_events(anon_id, occurred_at);
CREATE INDEX cc_events_campaign_idx ON cc_events(utm_campaign) WHERE utm_campaign IS NOT NULL;

-- Links an anonymous visitor to an account once they sign in (only with consent).
CREATE TABLE cc_identity_links (
  anon_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_touch jsonb,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (anon_id, user_id)
);

-- ───────────────────────── infrastructure ─────────────────────────
CREATE TABLE cc_health_checks (
  id bigserial PRIMARY KEY,
  service text NOT NULL,
  status text NOT NULL CHECK (status IN ('operational','degraded','down','not_configured')),
  response_ms int,
  http_status int,
  detail text,
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cc_health_checks_service_idx ON cc_health_checks(service, checked_at DESC);

CREATE TABLE cc_saved_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES cc_admins(id) ON DELETE CASCADE,
  name text NOT NULL,
  report text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Defaults. Flags start off everywhere except where the marketplace already behaves that way.
INSERT INTO cc_feature_flags(key, environment, enabled, description)
SELECT k, e, en, d FROM (VALUES
  ('vendor_registration', true, 'Vendors can apply from the marketplace'),
  ('customer_registration', true, 'Customers can create accounts'),
  ('checkout', true, 'Checkout is open'),
  ('rental_extensions', true, 'Customers can request rental extensions'),
  ('reviews', true, 'Customers can leave reviews'),
  ('favorites', true, 'Favourites are enabled'),
  ('discount_codes', true, 'Discount codes are accepted at checkout'),
  ('referral_program', false, 'Referral programme (not implemented in the marketplace yet)'),
  ('maintenance_mode', false, 'Show a maintenance notice on the marketplace')
) AS f(k, en, d) CROSS JOIN (VALUES ('development'),('staging'),('production')) AS env(e);
