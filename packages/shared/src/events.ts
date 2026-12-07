/**
 * Unified analytics event schema shared by roomsir.com, app.roomsir.com and
 * future native apps. Browser events are behavioural signals only; payments,
 * bookings and completed rentals are taken from the transaction database.
 */
export const PLATFORMS = ['marketing', 'marketplace', 'ios', 'android', 'backend'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const MARKETING_EVENTS = [
  'marketing_page_view',
  'marketing_section_view',
  'scroll_depth_reached',
  'animation_chapter_completed',
  'marketing_cta_clicked',
  'marketplace_redirect',
  'app_download_link_clicked',
  'partnership_form_submitted',
  'contact_form_submitted',
  'faq_opened',
  'journey_scrubber_used',
  'web_vitals',
] as const;

export const MARKETPLACE_EVENTS = [
  'marketplace_session_started',
  'customer_registered',
  'destination_selected',
  'product_searched',
  'product_viewed',
  'category_viewed',
  'rental_dates_selected',
  'favorite_added',
  'cart_item_added',
  'cart_item_removed',
  'checkout_started',
] as const;

/** Names only the backend may emit (client submissions are rejected). */
export const SERVER_ONLY_EVENTS = ['payment_confirmed', 'rental_confirmed', 'rental_delivered', 'rental_completed', 'rental_extended', 'vendor_application_submitted', 'vendor_product_published'] as const;

export const CLIENT_EVENTS = [...MARKETING_EVENTS, ...MARKETPLACE_EVENTS] as const;
export type ClientEventName = (typeof CLIENT_EVENTS)[number];

/** Property keys accepted on client events. Anything else is dropped. */
export const ALLOWED_EVENT_PROPS = [
  'section', 'chapter', 'depth', 'cta', 'target', 'category', 'destination', 'query', 'resultCount', 'productId', 'categoryId',
  'serviceAreaId', 'faq', 'store', 'metric', 'value', 'rating', 'durationMs', 'startDate', 'endDate', 'quantity', 'form', 'variant',
] as const;

/** Funnel stages of the unified customer journey and where each is measured. */
export const JOURNEY_STAGES = [
  { key: 'website_visit', label: 'Website visit', source: 'cc_events: marketing_page_view' },
  { key: 'section_engaged', label: 'Section engagement', source: 'cc_events: marketing_section_view / scroll_depth_reached ≥ 50' },
  { key: 'cta_click', label: 'Marketplace CTA click', source: 'cc_events: marketplace_redirect' },
  { key: 'marketplace_session', label: 'Marketplace session', source: 'cc_events marketplace_session_started + analytics_events marketplace_visit' },
  { key: 'product_view', label: 'Product view', source: 'product_viewed / product_view' },
  { key: 'dates_selected', label: 'Rental dates selected', source: 'rental_dates_selected' },
  { key: 'cart_add', label: 'Add to cart', source: 'cart_item_added / cart_added' },
  { key: 'checkout', label: 'Checkout started', source: 'orders created (server)' },
  { key: 'payment', label: 'Successful payment', source: 'orders.paid_at (server)' },
  { key: 'delivered', label: 'Rental delivered', source: 'fulfillments.delivered_at (server)' },
  { key: 'completed', label: 'Rental completed', source: 'fulfillments.completed_at (server)' },
  { key: 'repeat', label: 'Repeat booking', source: 'customers with ≥ 2 paid orders (server)' },
] as const;

/**
 * Fulfilment transitions an administrator may request. Mirrors the marketplace's
 * status machine (roomsir-app packages/validation/src/status.ts), which stays
 * authoritative: the marketplace API re-validates every transition.
 */
export const ADMIN_TRANSITIONS: Record<string, string[]> = {
  pending_payment: ['cancelled'],
  payment_confirmed: ['cancelled'],
  awaiting_vendor_confirmation: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'out_for_delivery', 'cancelled'],
  preparing: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'disputed'],
  delivered: ['active', 'awaiting_collection', 'returned', 'disputed'],
  active: ['awaiting_collection', 'returned', 'disputed'],
  awaiting_collection: ['returned', 'disputed'],
  returned: ['completed', 'disputed'],
  completed: ['disputed'],
  cancelled: [],
  disputed: ['completed', 'returned', 'cancelled'],
};
