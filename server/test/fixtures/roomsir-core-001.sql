-- Roomsir core schema. Money columns are integer minor units (bigint).
CREATE EXTENSION IF NOT EXISTS citext;

CREATE OR REPLACE FUNCTION immutable_tags_text(text[]) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(array_to_string($1, ' '), '') $$;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$ LANGUAGE plpgsql;

-- ───────────────────────── identity ─────────────────────────
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext UNIQUE,
  password_hash text,
  full_name text NOT NULL DEFAULT '',
  phone text,
  avatar_url text,
  email_verified_at timestamptz,
  locale text NOT NULL DEFAULT 'en',
  currency char(3) NOT NULL DEFAULT 'EUR',
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  marketing_opt_in boolean NOT NULL DEFAULT false,
  analytics_consent boolean,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE oauth_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google','apple')),
  provider_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_user_id)
);

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('customer','vendor','admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('verify_email','reset_password','oauth_state')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── geography ─────────────────────────
CREATE TABLE countries (
  code char(2) PRIMARY KEY,
  name text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'EUR',
  tax_rate_bps int NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 5000),
  rental_conditions text,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE service_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code char(2) NOT NULL REFERENCES countries(code),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  timezone text NOT NULL,
  center_lat double precision NOT NULL,
  center_lng double precision NOT NULL,
  radius_km numeric(6,2) NOT NULL CHECK (radius_km > 0),
  image_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hotels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_area_id uuid NOT NULL REFERENCES service_areas(id),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'hotel' CHECK (kind IN ('hotel','hostel','resort','apartment','other')),
  address text NOT NULL,
  lat double precision,
  lng double precision,
  google_place_id text UNIQUE,
  is_partner boolean NOT NULL DEFAULT false,
  partner_since date,
  image_url text,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hotels_area_idx ON hotels(service_area_id);
CREATE INDEX hotels_name_idx ON hotels USING gin (to_tsvector('simple', name || ' ' || address));

-- ───────────────────────── catalogue ─────────────────────────
CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES categories(id),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  image_url text,
  icon text,
  sort_order int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  vendor_id uuid,
  kind text NOT NULL CHECK (kind IN ('product_image','document','avatar','review_image','logo')),
  path text NOT NULL,
  mime text NOT NULL,
  size_bytes int NOT NULL,
  width int,
  height int,
  variants jsonb NOT NULL DEFAULT '{}',
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vendor_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  legal_name text NOT NULL,
  registration_number text,
  vat_number text,
  business_type text NOT NULL DEFAULT 'company',
  country_code char(2) REFERENCES countries(code),
  address text,
  contact_name text,
  contact_email citext,
  contact_phone text,
  website text,
  description text,
  logo_url text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','under_review','approved','rejected','suspended')),
  operating_hours jsonb NOT NULL DEFAULT '{}',
  delivery_capabilities text[] NOT NULL DEFAULT '{}',
  delivery_conditions text,
  collection_arrangements text,
  commission_bps int NOT NULL DEFAULT 1500 CHECK (commission_bps BETWEEN 0 AND 10000),
  auto_accept_orders boolean NOT NULL DEFAULT false,
  stripe_account_id text UNIQUE,
  stripe_charges_enabled boolean NOT NULL DEFAULT false,
  stripe_payouts_enabled boolean NOT NULL DEFAULT false,
  stripe_details_submitted boolean NOT NULL DEFAULT false,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  review_note text,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER vendor_profiles_updated BEFORE UPDATE ON vendor_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE files ADD CONSTRAINT files_vendor_fk FOREIGN KEY (vendor_id) REFERENCES vendor_profiles(id) ON DELETE SET NULL;

CREATE TABLE vendor_members (
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','manager','staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vendor_id, user_id)
);
CREATE INDEX vendor_members_user_idx ON vendor_members(user_id);

CREATE TABLE vendor_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  email citext NOT NULL,
  role text NOT NULL CHECK (role IN ('manager','staff')),
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, email)
);

CREATE TABLE vendor_service_areas (
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  service_area_id uuid NOT NULL REFERENCES service_areas(id),
  PRIMARY KEY (vendor_id, service_area_id)
);
CREATE TABLE vendor_categories (
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id),
  PRIMARY KEY (vendor_id, category_id)
);
CREATE TABLE vendor_documents (
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES files(id),
  PRIMARY KEY (vendor_id, file_id)
);
CREATE TABLE vendor_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  changes jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE TABLE inventory_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'warehouse' CHECK (kind IN ('hotel','warehouse','vendor_location','other')),
  hotel_id uuid REFERENCES hotels(id),
  service_area_id uuid REFERENCES service_areas(id),
  address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  specifications jsonb NOT NULL DEFAULT '[]',
  condition text NOT NULL DEFAULT 'very_good',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','active','paused','archived','rejected')),
  currency char(3) NOT NULL DEFAULT 'EUR',
  daily_price bigint NOT NULL CHECK (daily_price >= 0),
  first_day_price bigint CHECK (first_day_price >= 0),
  additional_day_price bigint CHECK (additional_day_price >= 0),
  weekly_price bigint CHECK (weekly_price >= 0),
  monthly_price bigint CHECK (monthly_price >= 0),
  quantity_discounts jsonb NOT NULL DEFAULT '[]',
  deposit_amount bigint NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  delivery_fee bigint NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  total_quantity int NOT NULL DEFAULT 1 CHECK (total_quantity >= 0),
  min_rental_days int NOT NULL DEFAULT 1 CHECK (min_rental_days >= 1),
  max_rental_days int NOT NULL DEFAULT 60 CHECK (max_rental_days >= min_rental_days),
  lead_days int NOT NULL DEFAULT 1 CHECK (lead_days >= 0),
  rental_conditions text,
  return_instructions text,
  tags text[] NOT NULL DEFAULT '{}',
  requires_vendor_confirmation boolean NOT NULL DEFAULT true,
  inventory_location_id uuid REFERENCES inventory_locations(id) ON DELETE SET NULL,
  is_featured boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  rating_avg numeric(3,2),
  rating_count int NOT NULL DEFAULT 0,
  booking_count int NOT NULL DEFAULT 0,
  view_count int NOT NULL DEFAULT 0,
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(name,'')), 'A') ||
    setweight(to_tsvector('simple', immutable_tags_text(tags)), 'B') ||
    setweight(to_tsvector('simple', coalesce(description,'')), 'C')
  ) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER products_updated BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX products_vendor_idx ON products(vendor_id);
CREATE INDEX products_status_idx ON products(status);
CREATE INDEX products_search_idx ON products USING gin(search);

CREATE TABLE product_categories (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id),
  PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_cat_idx ON product_categories(category_id);
CREATE TABLE product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  url text NOT NULL,
  srcset text,
  alt text,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_images_product_idx ON product_images(product_id, sort_order);
CREATE TABLE product_service_areas (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  service_area_id uuid NOT NULL REFERENCES service_areas(id),
  PRIMARY KEY (product_id, service_area_id)
);
CREATE INDEX product_service_areas_area_idx ON product_service_areas(service_area_id);
CREATE TABLE product_hotels (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  hotel_id uuid NOT NULL REFERENCES hotels(id),
  PRIMARY KEY (product_id, hotel_id)
);
CREATE INDEX product_hotels_hotel_idx ON product_hotels(hotel_id);

-- Curated, admin-managed merchandising (seasonal collections and campaigns).
CREATE TABLE collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  image_url text,
  service_area_id uuid REFERENCES service_areas(id),
  starts_on date,
  ends_on date,
  sort_order int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE collection_products (
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (collection_id, product_id)
);
CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text,
  cta_label text,
  cta_link text,
  image_url text,
  service_area_id uuid REFERENCES service_areas(id),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true
);

-- ───────────────────────── inventory ─────────────────────────
-- Units taken out of service for a period (maintenance, damage, unavailable).
CREATE TABLE inventory_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity int NOT NULL CHECK (quantity > 0),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  reason text NOT NULL CHECK (reason IN ('maintenance','damaged','unavailable','lost')),
  note text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_blocks_product_idx ON inventory_blocks(product_id, start_date, end_date);

-- Reservations hold units for date ranges. status=hold expires at expires_at.
CREATE TABLE inventory_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id),
  quantity int NOT NULL CHECK (quantity > 0),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  status text NOT NULL CHECK (status IN ('hold','confirmed','released','completed')),
  expires_at timestamptz,
  order_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER inventory_reservations_updated BEFORE UPDATE ON inventory_reservations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX inventory_reservations_lookup_idx ON inventory_reservations(product_id, start_date, end_date) WHERE status IN ('hold','confirmed');
CREATE INDEX inventory_reservations_expiry_idx ON inventory_reservations(expires_at) WHERE status = 'hold';

-- ───────────────────────── shopping ─────────────────────────
CREATE TABLE carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  guest_token_hash text UNIQUE,
  promo_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR guest_token_hash IS NOT NULL)
);
CREATE TRIGGER carts_updated BEFORE UPDATE ON carts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  service_area_id uuid NOT NULL REFERENCES service_areas(id),
  hotel_id uuid REFERENCES hotels(id),
  price_snapshot bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER cart_items_updated BEFORE UPDATE ON cart_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Identical products stack only when dates, delivery location and pricing match.
CREATE UNIQUE INDEX cart_items_stack_idx ON cart_items (cart_id, product_id, start_date, end_date, service_area_id, coalesce(hotel_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE favorites (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE saved_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('address','accommodation')),
  label text NOT NULL,
  service_area_id uuid REFERENCES service_areas(id),
  hotel_id uuid REFERENCES hotels(id),
  address text NOT NULL,
  room_number text,
  lat double precision,
  lng double precision,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE discount_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code citext NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('percent','fixed')),
  value int NOT NULL CHECK (value > 0),
  currency char(3) NOT NULL DEFAULT 'EUR',
  min_subtotal bigint,
  max_discount bigint,
  starts_at timestamptz,
  ends_at timestamptz,
  max_redemptions int,
  redemptions_count int NOT NULL DEFAULT 0,
  per_user_limit int,
  is_active boolean NOT NULL DEFAULT true,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── orders ─────────────────────────
CREATE SEQUENCE order_number_seq START 100001;

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE DEFAULT ('RS-' || nextval('order_number_seq')),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  cart_id uuid REFERENCES carts(id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_email citext NOT NULL,
  customer_phone text,
  currency char(3) NOT NULL,
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','paid','partially_refunded','refunded','failed','expired')),
  rental_subtotal bigint NOT NULL,
  quantity_discounts bigint NOT NULL DEFAULT 0,
  delivery_fees bigint NOT NULL DEFAULT 0,
  promo_code text,
  promo_discount bigint NOT NULL DEFAULT 0,
  deposits bigint NOT NULL DEFAULT 0,
  tax bigint NOT NULL DEFAULT 0,
  tax_rate_bps int NOT NULL DEFAULT 0,
  total bigint NOT NULL,
  platform_revenue bigint NOT NULL DEFAULT 0,
  amount_refunded bigint NOT NULL DEFAULT 0,
  service_area_id uuid NOT NULL REFERENCES service_areas(id),
  hotel_id uuid REFERENCES hotels(id),
  accommodation_name text,
  delivery_address text NOT NULL,
  room_number text,
  delivery_instructions text,
  lat double precision,
  lng double precision,
  billing jsonb,
  notes text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  guest_token_hash text,
  stripe_checkout_session_id text UNIQUE,
  stripe_payment_intent_id text UNIQUE,
  payment_provider text NOT NULL DEFAULT 'stripe' CHECK (payment_provider IN ('stripe','dev')),
  consent jsonb NOT NULL DEFAULT '{}',
  paid_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER orders_updated BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX orders_user_idx ON orders(user_id, created_at DESC);
ALTER TABLE inventory_reservations ADD CONSTRAINT inventory_reservations_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;

-- One fulfillment per vendor per order. Financial snapshot at time of order.
CREATE TABLE fulfillments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id),
  status text NOT NULL DEFAULT 'pending_payment',
  requires_confirmation boolean NOT NULL DEFAULT true,
  rental_net bigint NOT NULL,
  delivery_fee bigint NOT NULL,
  deposit bigint NOT NULL,
  promo_share bigint NOT NULL DEFAULT 0,
  commission_bps int NOT NULL,
  commission bigint NOT NULL,
  vendor_earnings bigint NOT NULL,
  tax bigint NOT NULL DEFAULT 0,
  refunded_amount bigint NOT NULL DEFAULT 0,
  deposit_refunded bigint NOT NULL DEFAULT 0,
  start_date date NOT NULL,
  end_date date NOT NULL,
  confirmed_at timestamptz,
  delivered_at timestamptz,
  returned_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, vendor_id),
  CHECK (status IN ('pending_payment','payment_confirmed','awaiting_vendor_confirmation','confirmed','preparing','out_for_delivery','delivered','active','awaiting_collection','returned','completed','cancelled','disputed'))
);
CREATE TRIGGER fulfillments_updated BEFORE UPDATE ON fulfillments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX fulfillments_vendor_idx ON fulfillments(vendor_id, status, start_date);

CREATE TABLE order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  fulfillment_id uuid NOT NULL REFERENCES fulfillments(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  product_name text NOT NULL,
  product_image text,
  quantity int NOT NULL CHECK (quantity > 0),
  start_date date NOT NULL,
  end_date date NOT NULL,
  days int NOT NULL,
  plan text NOT NULL,
  unit_price bigint NOT NULL,
  rental_gross bigint NOT NULL,
  quantity_discount bigint NOT NULL DEFAULT 0,
  rental_net bigint NOT NULL,
  deposit bigint NOT NULL DEFAULT 0,
  pricing_snapshot jsonb NOT NULL,
  reservation_id uuid REFERENCES inventory_reservations(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_items_order_idx ON order_items(order_id);
CREATE INDEX order_items_product_idx ON order_items(product_id);

CREATE TABLE order_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  fulfillment_id uuid REFERENCES fulfillments(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'status',
  from_status text,
  to_status text,
  actor_type text NOT NULL CHECK (actor_type IN ('system','vendor','customer','admin')),
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events(order_id, created_at);

CREATE TABLE commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id uuid NOT NULL UNIQUE REFERENCES fulfillments(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id),
  base_amount bigint NOT NULL,
  rate_bps int NOT NULL,
  amount bigint NOT NULL,
  adjusted_amount bigint NOT NULL,
  currency char(3) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  kind text NOT NULL DEFAULT 'order' CHECK (kind IN ('order','extension')),
  extension_id uuid,
  provider text NOT NULL CHECK (provider IN ('stripe','dev')),
  provider_ref text NOT NULL,
  amount bigint NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL CHECK (status IN ('succeeded','failed','refunded','partially_refunded')),
  processing_fee bigint,
  receipt_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref)
);

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  fulfillment_id uuid REFERENCES fulfillments(id),
  payment_id uuid REFERENCES payments(id),
  amount bigint NOT NULL CHECK (amount > 0),
  rental_portion bigint NOT NULL DEFAULT 0,
  deposit_portion bigint NOT NULL DEFAULT 0,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed')),
  provider_ref text,
  idempotency_key text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id),
  fulfillment_id uuid NOT NULL UNIQUE REFERENCES fulfillments(id),
  amount bigint NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','scheduled','paid','failed','reversed','cancelled')),
  stripe_transfer_id text UNIQUE,
  available_on date,
  paid_at timestamptz,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER payouts_updated BEFORE UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Delivery and collection legs of a fulfillment.
CREATE TABLE deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id uuid NOT NULL REFERENCES fulfillments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('delivery','collection')),
  scheduled_date date NOT NULL,
  time_window text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','in_progress','done','failed','cancelled')),
  completed_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fulfillment_id, kind)
);

CREATE TABLE rental_extensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  fulfillment_id uuid NOT NULL REFERENCES fulfillments(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  previous_end_date date NOT NULL,
  new_end_date date NOT NULL,
  additional_amount bigint NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','awaiting_payment','approved','rejected','cancelled')),
  hold_reservation_ids uuid[] NOT NULL DEFAULT '{}',
  stripe_checkout_session_id text UNIQUE,
  vendor_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
ALTER TABLE payments ADD CONSTRAINT payments_extension_fk FOREIGN KEY (extension_id) REFERENCES rental_extensions(id);
-- Only one open extension per fulfillment.
CREATE UNIQUE INDEX rental_extensions_open_idx ON rental_extensions(fulfillment_id) WHERE status IN ('requested','awaiting_payment');

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES vendor_profiles(id),
  order_item_id uuid NOT NULL UNIQUE REFERENCES order_items(id),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  rating int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title text,
  body text NOT NULL,
  image_file_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  moderation_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_product_idx ON reviews(product_id, status, created_at DESC);

-- Ratings are recalculated only from approved reviews.
CREATE OR REPLACE FUNCTION refresh_product_rating() RETURNS trigger AS $$
DECLARE pid uuid := coalesce(NEW.product_id, OLD.product_id);
BEGIN
  UPDATE products p SET
    rating_count = s.c,
    rating_avg = CASE WHEN s.c = 0 THEN NULL ELSE s.a END
  FROM (SELECT count(*)::int c, round(avg(rating)::numeric, 2) a FROM reviews WHERE product_id = pid AND status = 'approved') s
  WHERE p.id = pid;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER reviews_rating AFTER INSERT OR UPDATE OR DELETE ON reviews FOR EACH ROW EXECUTE FUNCTION refresh_product_rating();

-- ───────────────────────── communication ─────────────────────────
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  audience text NOT NULL DEFAULT 'customer' CHECK (audience IN ('customer','vendor')),
  vendor_id uuid REFERENCES vendor_profiles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  link text,
  dedupe_key text UNIQUE,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, audience, created_at DESC);

CREATE TABLE notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email_orders boolean NOT NULL DEFAULT true,
  email_reminders boolean NOT NULL DEFAULT true,
  email_marketing boolean NOT NULL DEFAULT false,
  email_vendor boolean NOT NULL DEFAULT true,
  push_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  vendor_id uuid REFERENCES vendor_profiles(id),
  order_id uuid REFERENCES orders(id),
  kind text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  author_role text NOT NULL CHECK (author_role IN ('customer','vendor','support')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  fulfillment_id uuid REFERENCES fulfillments(id),
  opened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  opened_by_role text NOT NULL CHECK (opened_by_role IN ('customer','vendor','admin')),
  kind text NOT NULL CHECK (kind IN ('damage','missing_item','not_delivered','quality','billing','other')),
  description text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_review','resolved','rejected')),
  resolution text,
  support_ticket_id uuid REFERENCES support_tickets(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

-- ───────────────────────── platform ─────────────────────────
CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_role text,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  data jsonb,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity, entity_id);

CREATE TABLE analytics_events (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  anon_id text,
  props jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_events_name_idx ON analytics_events(name, created_at);

-- Retry-safe background jobs. dedupe_key makes enqueueing idempotent.
CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  kind text NOT NULL,
  dedupe_key text UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 5,
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER jobs_updated BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX jobs_due_idx ON jobs(run_at) WHERE status = 'pending';

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email citext NOT NULL,
  subject text NOT NULL,
  html text NOT NULL,
  text_body text NOT NULL,
  template text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','logged','failed')),
  provider_ref text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE TABLE stripe_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE TABLE legal_documents (
  slug text PRIMARY KEY,
  title text NOT NULL,
  version text NOT NULL,
  body_md text NOT NULL,
  is_reviewed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE consent_records (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  anon_id text,
  kind text NOT NULL,
  version text,
  granted boolean NOT NULL,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
