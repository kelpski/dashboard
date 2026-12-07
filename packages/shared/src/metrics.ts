/**
 * Metric definitions shown next to every KPI ("how is this calculated?").
 * The SQL that implements them lives in server/src/routes/dashboard.ts; keep
 * the two in step. Money is always integer minor units (cents).
 */
export type MetricFormat = 'money' | 'count' | 'percent' | 'days';
export type MetricSource = 'transactions' | 'analytics' | 'accounts' | 'operations' | 'expenses';

export interface MetricDef {
  key: string;
  label: string;
  format: MetricFormat;
  source: MetricSource;
  /** Plain-language definition and calculation. */
  definition: string;
  /** Where the detailed report lives in the UI. */
  link: string;
  /** true when a lower value is better (refunds, overdue...). */
  invert?: boolean;
  /** Point-in-time metrics have no previous-period comparison. */
  snapshot?: boolean;
}

export const METRICS: MetricDef[] = [
  { key: 'gbv', label: 'Gross booking value', format: 'money', source: 'transactions', link: '/finance', definition: 'Sum of order totals (rental, delivery, tax, minus discounts, excluding refundable deposits) for orders paid in the period. This is customer spend, not Roomsir revenue.' },
  { key: 'platform_revenue', label: 'Platform revenue', format: 'money', source: 'transactions', link: '/finance/commissions', definition: 'Roomsir commission snapshotted on each vendor fulfilment at the time of order, for orders paid in the period. Vendor earnings are excluded.' },
  { key: 'net_platform_revenue', label: 'Net platform revenue', format: 'money', source: 'transactions', link: '/finance', definition: 'Platform revenue minus the commission share of rental refunds issued in the period, minus Stripe processing fees where recorded.' },
  { key: 'expenses', label: 'Operating expenses', format: 'money', source: 'expenses', link: '/finance/expenses', invert: true, definition: 'Operating expenses recorded in the Control Center with a date in the period, plus manually recorded campaign spend. Only what was recorded is included.' },
  { key: 'operating_profit', label: 'Estimated operating profit', format: 'money', source: 'expenses', link: '/finance', definition: 'Net platform revenue minus recorded operating expenses. Management estimate, not an accounting figure.' },
  { key: 'bookings', label: 'Bookings', format: 'count', source: 'transactions', link: '/orders', definition: 'Orders whose payment succeeded in the period.' },
  { key: 'active_rentals', label: 'Active rentals', format: 'count', source: 'operations', link: '/orders?status=active', snapshot: true, definition: 'Vendor fulfilments currently delivered, active or awaiting collection.' },
  { key: 'upcoming_rentals', label: 'Upcoming rentals', format: 'count', source: 'operations', link: '/orders', snapshot: true, definition: 'Confirmed fulfilments whose rental starts today or later and are not yet delivered.' },
  { key: 'completed_rentals', label: 'Completed rentals', format: 'count', source: 'operations', link: '/orders?status=completed', definition: 'Fulfilments marked completed in the period.' },
  { key: 'cancelled_rentals', label: 'Cancelled rentals', format: 'count', source: 'operations', link: '/orders?status=cancelled', invert: true, definition: 'Fulfilments cancelled in the period (by customer, vendor, admin or automatically).' },
  { key: 'aov', label: 'Average order value', format: 'money', source: 'transactions', link: '/analytics/business', definition: 'Gross booking value divided by bookings in the period.' },
  { key: 'avg_duration', label: 'Average rental duration', format: 'days', source: 'transactions', link: '/analytics/business', definition: 'Average of rental days per order item on orders paid in the period (inclusive day count).' },
  { key: 'customers_total', label: 'Registered customers', format: 'count', source: 'accounts', link: '/customers', snapshot: true, definition: 'User accounts that are not deleted.' },
  { key: 'customers_new', label: 'New customers', format: 'count', source: 'accounts', link: '/customers', definition: 'Accounts registered in the period.' },
  { key: 'customers_returning', label: 'Returning customers', format: 'count', source: 'transactions', link: '/analytics/retention', definition: 'Customers who paid an order in the period and had at least one earlier paid order.' },
  { key: 'vendors_active', label: 'Active vendors', format: 'count', source: 'accounts', link: '/vendors', snapshot: true, definition: 'Vendors with status approved.' },
  { key: 'vendor_applications', label: 'Pending vendor applications', format: 'count', source: 'accounts', link: '/vendors/applications', snapshot: true, definition: 'Vendor profiles submitted and waiting for review (pending or under review).' },
  { key: 'hotel_partners', label: 'Active hotel partners', format: 'count', source: 'accounts', link: '/hotels', snapshot: true, definition: 'Active hotels flagged as official Roomsir partners.' },
  { key: 'products_published', label: 'Published products', format: 'count', source: 'operations', link: '/products', snapshot: true, definition: 'Products with status active.' },
  { key: 'website_visitors', label: 'Website visitors', format: 'count', source: 'analytics', link: '/analytics/website', definition: 'Distinct anonymous visitors with at least one marketing_page_view from roomsir.com in the period. Only visitors who consented to analytics are counted.' },
  { key: 'marketplace_visitors', label: 'Marketplace visitors', format: 'count', source: 'analytics', link: '/analytics/marketplace', definition: 'Distinct visitors (anonymous id or account) with a marketplace visit event in the period, consented visitors only.' },
  { key: 'web_to_market_cr', label: 'Website → marketplace', format: 'percent', source: 'analytics', link: '/analytics/journey', definition: 'Website visitors who clicked through to the marketplace (marketplace_redirect) divided by website visitors.' },
  { key: 'market_to_booking_cr', label: 'Marketplace → booking', format: 'percent', source: 'analytics', link: '/analytics/journey', definition: 'Bookings divided by marketplace visitors in the period. Bookings come from the order database; visitors only include consented sessions, so this rate can overstate conversion.' },
  { key: 'payouts_pending', label: 'Pending vendor payouts', format: 'money', source: 'transactions', link: '/finance/payouts', snapshot: true, definition: 'Payouts in pending or scheduled status.' },
  { key: 'refunds', label: 'Refunds issued', format: 'money', source: 'transactions', link: '/finance/refunds', invert: true, definition: 'Successful refunds created in the period, including deposit refunds.' },
  { key: 'refunds_outstanding', label: 'Outstanding refunds', format: 'money', source: 'transactions', link: '/finance/refunds', invert: true, snapshot: true, definition: 'Refunds still pending at the payment provider.' },
  { key: 'deposits_held', label: 'Deposits held', format: 'money', source: 'transactions', link: '/finance/deposits', snapshot: true, definition: 'Refundable deposits collected on fulfilments that are not completed or cancelled, minus deposits already returned. A liability, never revenue.' },
  { key: 'deliveries_upcoming', label: 'Upcoming deliveries', format: 'count', source: 'operations', link: '/operations/deliveries', snapshot: true, definition: 'Scheduled delivery legs in the next 7 days.' },
  { key: 'returns_overdue', label: 'Overdue returns', format: 'count', source: 'operations', link: '/operations/collections', invert: true, snapshot: true, definition: 'Fulfilments whose rental ended before today and which are still with the customer.' },
];

export const METRIC_MAP: Record<string, MetricDef> = Object.fromEntries(METRICS.map((m) => [m.key, m]));

export const PRESETS: Record<string, { label: string; metrics: string[] }> = {
  founder: { label: 'Founder', metrics: ['gbv', 'platform_revenue', 'operating_profit', 'bookings', 'active_rentals', 'customers_new', 'vendors_active', 'web_to_market_cr', 'market_to_booking_cr', 'vendor_applications', 'returns_overdue', 'payouts_pending'] },
  finance: { label: 'Finance', metrics: ['gbv', 'platform_revenue', 'net_platform_revenue', 'expenses', 'operating_profit', 'refunds', 'refunds_outstanding', 'deposits_held', 'payouts_pending', 'aov'] },
  operations: { label: 'Operations', metrics: ['active_rentals', 'upcoming_rentals', 'deliveries_upcoming', 'returns_overdue', 'completed_rentals', 'cancelled_rentals', 'avg_duration', 'products_published'] },
  marketing: { label: 'Marketing', metrics: ['website_visitors', 'marketplace_visitors', 'web_to_market_cr', 'market_to_booking_cr', 'customers_new', 'customers_returning', 'bookings', 'aov'] },
  support: { label: 'Customer support', metrics: ['active_rentals', 'returns_overdue', 'refunds_outstanding', 'cancelled_rentals', 'deliveries_upcoming', 'customers_new'] },
};
