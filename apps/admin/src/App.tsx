import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { Permission } from '@roomsir-cc/shared';
import { useSession } from '@/lib/session';
import { Layout } from '@/components/Layout';
import { Empty, Loading } from '@/components/ui';
import { Accept, Login } from '@/pages/Auth';
import { Dashboard } from '@/pages/Dashboard';
import { Activity } from '@/pages/Activity';
import { Insights } from '@/pages/Insights';
import * as A from '@/pages/Analytics';
import * as L from '@/pages/Lists';
import * as D from '@/pages/Details';
import { FinanceOverview, Stripe } from '@/pages/Finance';
import { Content } from '@/pages/Content';
import * as S from '@/pages/System';
import { Team } from '@/pages/Team';
import { Flags, Settings } from '@/pages/Settings';
import { Reports } from '@/pages/Reports';
import { Security } from '@/pages/Security';

/** Signed in with a verified second factor, or sent to /login (which resumes MFA if needed). */
function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  const loc = useLocation();
  if (loading) return <div className="p-10"><Loading /></div>;
  if (!session?.admin?.mfaVerified) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

/** UI guard only; the API enforces every permission on its own. */
function P({ perm, children }: { perm: Permission; children: ReactNode }) {
  const { can } = useSession();
  return can(perm) ? <>{children}</> : <Empty title="You don't have access to this page">Ask an owner or super admin if your role should include it.</Empty>;
}

const routes: [string, Permission, ReactNode][] = [
  ['/', 'dashboard.view', <Dashboard />],
  ['/activity', 'dashboard.view', <Activity />],
  ['/insights', 'dashboard.view', <Insights />],
  ['/analytics/website', 'analytics.view', <A.Website />],
  ['/analytics/sections', 'analytics.view', <A.Sections />],
  ['/analytics/conversions', 'analytics.view', <A.Conversions />],
  ['/analytics/seo', 'analytics.view', <A.Seo />],
  ['/analytics/marketplace', 'analytics.view', <A.Marketplace />],
  ['/analytics/products', 'analytics.view', <A.Products />],
  ['/analytics/demand', 'analytics.view', <A.Demand />],
  ['/analytics/retention', 'analytics.view', <A.Retention />],
  ['/analytics/journey', 'analytics.view', <A.Journey />],
  ['/analytics/geo', 'analytics.view', <A.Geo />],
  ['/analytics/campaigns', 'marketing.view', <A.Campaigns />],
  ['/analytics/native', 'analytics.view', <A.Native />],
  ['/customers', 'customers.view', <L.Customers />],
  ['/customers/:id', 'customers.view', <D.CustomerDetail />],
  ['/vendors', 'vendors.view', <L.Vendors />],
  ['/vendors/applications', 'vendors.view', <L.VendorApplications />],
  ['/vendors/:id', 'vendors.view', <D.VendorDetail />],
  ['/products', 'catalog.view', <L.Products />],
  ['/products/:id', 'catalog.view', <D.ProductDetail />],
  ['/catalog/categories', 'catalog.view', <L.Categories />],
  ['/catalog/reviews', 'catalog.view', <L.Reviews />],
  ['/catalog/destinations', 'catalog.view', <L.Destinations />],
  ['/hotels', 'catalog.view', <L.Hotels />],
  ['/hotels/pipeline', 'vendors.view', <L.HotelPipeline />],
  ['/orders', 'orders.view', <L.Orders />],
  ['/orders/:id', 'orders.view', <D.OrderDetail />],
  ['/rentals', 'orders.view', <L.Rentals />],
  ['/deliveries', 'orders.view', <L.Deliveries />],
  ['/extensions', 'orders.view', <L.Extensions />],
  ['/operations/disputes', 'support.view', <L.Disputes />],
  ['/operations/disputes/:id', 'support.view', <D.DisputeDetail />],
  ['/operations/support', 'support.view', <L.Tickets />],
  ['/operations/support/:id', 'support.view', <D.TicketDetail />],
  ['/inbox', 'support.view', <L.Inbox />],
  ['/inbox/:id', 'support.view', <D.InquiryDetail />],
  ['/finance', 'finance.view', <FinanceOverview />],
  ['/finance/stripe', 'finance.view', <Stripe />],
  ['/finance/payments', 'finance.view', <L.Payments />],
  ['/finance/refunds', 'finance.view', <L.Refunds />],
  ['/finance/payouts', 'finance.view', <L.Payouts />],
  ['/finance/commissions', 'finance.view', <L.Commissions />],
  ['/finance/deposits', 'finance.view', <L.Deposits />],
  ['/finance/expenses', 'finance.view', <L.Expenses />],
  ['/content', 'marketing.view', <Content />],
  ['/marketing/campaigns', 'marketing.view', <L.CampaignSetup />],
  ['/marketing/discounts', 'marketing.view', <L.Discounts />],
  ['/marketing/collections', 'marketing.view', <L.Collections />],
  ['/marketing/announcements', 'marketing.view', <L.Announcements />],
  ['/marketing/emails', 'marketing.view', <L.Emails />],
  ['/system', 'system.view', <S.Health />],
  ['/system/integrations', 'system.view', <S.Integrations />],
  ['/system/workflows', 'system.view', <S.Workflows />],
  ['/system/errors', 'system.view', <S.Errors />],
  ['/system/deployments', 'system.view', <S.Deployments />],
  ['/system/database', 'database.view', <S.DatabasePage />],
  ['/system/explorer', 'database.view', <L.Explorer />],
  ['/system/backups', 'system.view', <S.Backups />],
  ['/team', 'team.view', <Team />],
  ['/audit', 'audit.view', <L.Audit />],
  ['/privacy', 'privacy.manage', <L.Privacy />],
  ['/settings', 'settings.view', <Settings />],
  ['/settings/flags', 'settings.view', <Flags />],
  ['/reports', 'reports.export', <Reports />],
  ['/security', 'dashboard.view', <Security />],
];

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/accept" element={<Accept />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        {routes.map(([path, perm, el]) => <Route key={path} path={path} element={<P perm={perm}>{el}</P>} />)}
        <Route path="*" element={<Empty title="Page not found">Use the sidebar or press ⌘K to search.</Empty>} />
      </Route>
    </Routes>
  );
}
