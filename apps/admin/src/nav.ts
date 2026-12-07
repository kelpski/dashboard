import type { Permission } from '@roomsir-cc/shared';
import {
  Activity, BadgePercent, BarChart3, Bell, Boxes, Building2, CalendarClock, CircleDollarSign, ClipboardList, Cog, CreditCard, Database, FileText, Flag, Gauge, GitBranch, Globe2,
  HardDriveDownload, Hotel, Inbox, KeyRound, Landmark, LayoutDashboard, LifeBuoy, Lightbulb, LineChart, Mail, Map, Megaphone, MousePointerClick, Package, PiggyBank, Plug, Receipt,
  Repeat, Route, ScrollText, Search, ServerCog, ShieldCheck, ShoppingBag, Smartphone, Sparkles, Star, Store, Tags, Truck, Undo2, UserCog, Users, Wallet, Workflow, Bug, type LucideIcon,
} from 'lucide-react';

export interface NavItem { path: string; label: string; icon: LucideIcon; perm: Permission; keywords?: string; badge?: string }
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Overview', items: [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard.view', keywords: 'home kpi executive' },
    { path: '/activity', label: 'Live activity', icon: Activity, perm: 'dashboard.view', keywords: 'feed realtime' },
    { path: '/insights', label: 'Insights', icon: Lightbulb, perm: 'dashboard.view', keywords: 'alerts recommendations' },
  ] },
  { label: 'Analytics', items: [
    { path: '/analytics/website', label: 'Website', icon: Globe2, perm: 'analytics.view', keywords: 'roomsir.com traffic visitors sources' },
    { path: '/analytics/sections', label: 'Sections & scroll', icon: MousePointerClick, perm: 'analytics.view', keywords: 'scroll depth chapters cta faq' },
    { path: '/analytics/conversions', label: 'Conversions', icon: Sparkles, perm: 'analytics.view', keywords: 'goals cta app download' },
    { path: '/analytics/seo', label: 'Search (SEO)', icon: Search, perm: 'analytics.view', keywords: 'search console google keywords' },
    { path: '/analytics/marketplace', label: 'Marketplace', icon: ShoppingBag, perm: 'analytics.view', keywords: 'dau wau usage' },
    { path: '/analytics/products', label: 'Product performance', icon: Package, perm: 'analytics.view' },
    { path: '/analytics/demand', label: 'Demand', icon: LineChart, perm: 'analytics.view', keywords: 'search queries zero results seasonality' },
    { path: '/analytics/retention', label: 'Retention', icon: Repeat, perm: 'analytics.view', keywords: 'cohorts repeat clv' },
    { path: '/analytics/journey', label: 'Customer journey', icon: Route, perm: 'analytics.view', keywords: 'funnel attribution cross-domain' },
    { path: '/analytics/geo', label: 'Geography', icon: Map, perm: 'analytics.view', keywords: 'countries cities map' },
    { path: '/analytics/campaigns', label: 'Campaigns', icon: Megaphone, perm: 'marketing.view', keywords: 'roas cac utm ads' },
    { path: '/analytics/native', label: 'Native apps', icon: Smartphone, perm: 'analytics.view', keywords: 'ios android' },
  ] },
  { label: 'Marketplace', items: [
    { path: '/customers', label: 'Customers', icon: Users, perm: 'customers.view', keywords: 'users accounts' },
    { path: '/vendors', label: 'Vendors', icon: Store, perm: 'vendors.view', keywords: 'suppliers partners' },
    { path: '/vendors/applications', label: 'Vendor applications', icon: ClipboardList, perm: 'vendors.view', keywords: 'approve onboarding', badge: 'vendor_applications' },
    { path: '/products', label: 'Products', icon: Boxes, perm: 'catalog.view', keywords: 'catalog listings moderation', badge: 'products_pending' },
    { path: '/catalog/categories', label: 'Categories', icon: Tags, perm: 'catalog.view' },
    { path: '/catalog/reviews', label: 'Reviews', icon: Star, perm: 'catalog.view', badge: 'reviews_pending' },
    { path: '/catalog/destinations', label: 'Destinations', icon: Map, perm: 'catalog.view', keywords: 'service areas cities' },
    { path: '/hotels', label: 'Hotels', icon: Hotel, perm: 'catalog.view', keywords: 'accommodation partners' },
    { path: '/hotels/pipeline', label: 'Hotel pipeline', icon: Building2, perm: 'vendors.view', keywords: 'leads partnership crm' },
  ] },
  { label: 'Operations', items: [
    { path: '/orders', label: 'Orders', icon: Receipt, perm: 'orders.view', keywords: 'bookings' },
    { path: '/rentals', label: 'Rentals', icon: CalendarClock, perm: 'orders.view', keywords: 'fulfilments active overdue', badge: 'awaiting_vendor' },
    { path: '/deliveries', label: 'Deliveries', icon: Truck, perm: 'orders.view', keywords: 'collections logistics', badge: 'late_legs' },
    { path: '/extensions', label: 'Extensions', icon: Undo2, perm: 'orders.view', badge: 'extension_requests' },
    { path: '/operations/disputes', label: 'Disputes', icon: ShieldCheck, perm: 'support.view', keywords: 'incidents damage', badge: 'open_disputes' },
    { path: '/operations/support', label: 'Support tickets', icon: LifeBuoy, perm: 'support.view', badge: 'open_tickets' },
    { path: '/inbox', label: 'Inbox', icon: Inbox, perm: 'support.view', keywords: 'inquiries contact forms', badge: 'new_inquiries' },
  ] },
  { label: 'Finance', items: [
    { path: '/finance', label: 'Finance overview', icon: CircleDollarSign, perm: 'finance.view', keywords: 'revenue profit' },
    { path: '/finance/stripe', label: 'Stripe', icon: CreditCard, perm: 'finance.view', keywords: 'balance connect' },
    { path: '/finance/payments', label: 'Payments', icon: Wallet, perm: 'finance.view' },
    { path: '/finance/refunds', label: 'Refunds', icon: Undo2, perm: 'finance.view', badge: 'refunds_stuck' },
    { path: '/finance/payouts', label: 'Vendor payouts', icon: Landmark, perm: 'finance.view', badge: 'failed_payouts' },
    { path: '/finance/commissions', label: 'Commissions', icon: BadgePercent, perm: 'finance.view' },
    { path: '/finance/deposits', label: 'Deposits', icon: PiggyBank, perm: 'finance.view' },
    { path: '/finance/expenses', label: 'Expenses', icon: BarChart3, perm: 'finance.view', keywords: 'costs marketing spend' },
  ] },
  { label: 'Marketing', items: [
    { path: '/content', label: 'Website content', icon: FileText, perm: 'marketing.view', keywords: 'cms hero faq banner publish' },
    { path: '/marketing/campaigns', label: 'Campaign setup', icon: Megaphone, perm: 'marketing.view', keywords: 'utm spend' },
    { path: '/marketing/discounts', label: 'Discount codes', icon: BadgePercent, perm: 'marketing.view', keywords: 'promotions coupons' },
    { path: '/marketing/collections', label: 'Collections', icon: Sparkles, perm: 'marketing.view', keywords: 'featured' },
    { path: '/marketing/announcements', label: 'Announcements', icon: Bell, perm: 'marketing.view' },
    { path: '/marketing/emails', label: 'Email log', icon: Mail, perm: 'marketing.view', keywords: 'outbox deliverability' },
  ] },
  { label: 'Platform', items: [
    { path: '/system', label: 'System health', icon: Gauge, perm: 'system.view', keywords: 'uptime status' },
    { path: '/system/integrations', label: 'Integrations', icon: Plug, perm: 'system.view' },
    { path: '/system/workflows', label: 'Workflows', icon: Workflow, perm: 'system.view', keywords: 'jobs worker queue', badge: 'failed_jobs' },
    { path: '/system/errors', label: 'Errors', icon: Bug, perm: 'system.view', keywords: 'sentry failures' },
    { path: '/system/deployments', label: 'Deployments', icon: GitBranch, perm: 'system.view', keywords: 'github releases' },
    { path: '/system/database', label: 'Database', icon: ServerCog, perm: 'database.view', keywords: 'postgres monitoring' },
    { path: '/system/explorer', label: 'Data explorer', icon: Database, perm: 'database.view', keywords: 'tables records' },
    { path: '/system/backups', label: 'Backups', icon: HardDriveDownload, perm: 'system.view' },
  ] },
  { label: 'Administration', items: [
    { path: '/team', label: 'Team & roles', icon: UserCog, perm: 'team.view', keywords: 'admins invite permissions' },
    { path: '/audit', label: 'Audit log', icon: ScrollText, perm: 'audit.view' },
    { path: '/privacy', label: 'Privacy & GDPR', icon: ShieldCheck, perm: 'privacy.manage', keywords: 'consent deletion export', badge: 'privacy_due' },
    { path: '/settings', label: 'Settings', icon: Cog, perm: 'settings.view' },
    { path: '/settings/flags', label: 'Feature flags', icon: Flag, perm: 'settings.view' },
    { path: '/reports', label: 'Reports & exports', icon: FileText, perm: 'reports.export' },
    { path: '/security', label: 'My security', icon: KeyRound, perm: 'dashboard.view', keywords: 'password mfa sessions' },
  ] },
];
export const ALL_NAV = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));
