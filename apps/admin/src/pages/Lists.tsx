import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { download, patch, post, put } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ResourceTable } from '@/components/ResourceTable';
import { FormDialog, type FieldSpec } from '@/components/FormDialog';
import { Button, Note, PageHeader, ReasonDialog, Select } from '@/components/ui';

function useRefresh(resource: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['resource', resource] });
}
function List({ resource, title, description, actions, fixed, children, ...rest }: { resource: string; title: string; description?: ReactNode; actions?: ReactNode; fixed?: Record<string, string>; children?: ReactNode } & Partial<Parameters<typeof ResourceTable>[0]>) {
  return (<><PageHeader title={title} description={description} actions={actions} />{children}<ResourceTable resource={resource} fixed={fixed} {...rest} /></>);
}

export const Customers = () => <List resource="customers" title="Customers" description="Marketplace accounts with booking totals. Select a customer for their full profile." />;
export const Vendors = () => <List resource="vendors" title="Vendors" description="Rental companies on the marketplace: status, Stripe onboarding, performance." />;
export const VendorApplications = () => (
  <List resource="vendors" title="Vendor applications" description="Pending and under-review applications, oldest first. Open one to review documents and decide." fixed={{ 'f.status': 'pending,under_review', sort: 'created_at', dir: 'asc' }} />
);

export function Products() {
  const { can } = useSession();
  const refresh = useRefresh('products');
  const [bulk, setBulk] = useState<{ ids: string[]; action: string; clear: () => void } | null>(null);
  return (
    <>
      <List resource="products" title="Products" description="Every listing across vendors. Moderate, feature or pause in bulk; open one for full detail."
        selectable={can('catalog.manage') ? (ids, clear) => (
          <Select aria-label="Bulk action" value="" onChange={(e) => e.target.value && setBulk({ ids, action: e.target.value, clear })}>
            <option value="">Bulk action…</option><option value="activate">Activate</option><option value="pause">Pause</option><option value="feature">Feature</option><option value="unfeature">Unfeature</option><option value="archive">Archive</option>
          </Select>
        ) : undefined} />
      {bulk && <ReasonDialog open onClose={() => setBulk(null)} title={`${bulk.action[0].toUpperCase() + bulk.action.slice(1)} ${bulk.ids.length} products`} confirmLabel="Apply"
        onConfirm={async (reason) => { await post('/manage/products/bulk', { ids: bulk.ids, action: bulk.action, reason }); bulk.clear(); await refresh(); }} />}
    </>
  );
}

const categoryFields: FieldSpec[] = [
  { key: 'name', label: 'Name', required: true }, { key: 'slug', label: 'Slug', required: true, hint: 'Lowercase letters, digits and dashes.' },
  { key: 'description', label: 'Description', type: 'textarea' }, { key: 'icon', label: 'Icon name' }, { key: 'sortOrder', label: 'Sort order', type: 'number' }, { key: 'isActive', label: 'Active', type: 'bool' },
];
export function Categories() {
  const { can } = useSession();
  const refresh = useRefresh('categories');
  const [edit, setEdit] = useState<any | null>(null);
  return (
    <>
      <List resource="categories" title="Categories" description="Marketplace categories. Changes apply to the marketplace immediately and are audited."
        actions={can('catalog.manage') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({})}>New category</Button>}
        rowActions={can('catalog.manage') ? (r) => <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>Edit</Button> : undefined} />
      {edit && <FormDialog open onClose={() => setEdit(null)} title={edit.id ? `Edit ${edit.name}` : 'New category'} fields={categoryFields}
        initial={edit.id ? { name: edit.name, slug: edit.slug, sortOrder: edit.sort_order ?? 0, isActive: edit.active ?? true, description: edit.description ?? '' } : { isActive: true, sortOrder: 0 }}
        onSubmit={async (v) => { edit.id ? await patch(`/manage/categories/${edit.id}`, v) : await post('/manage/categories', v); await refresh(); }} />}
    </>
  );
}

export function Reviews() {
  const { can } = useSession();
  const refresh = useRefresh('reviews');
  const act = async (id: string, status: string) => { await post(`/manage/reviews/${id}/moderate`, { status }); await refresh(); };
  return <List resource="reviews" title="Reviews" description="Customer reviews of products and vendors."
    rowActions={can('catalog.manage') ? (r) => r.status === 'pending' && <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => act(r.id, 'approved')}>Approve</Button><Button size="sm" variant="ghost" onClick={() => act(r.id, 'rejected')}>Reject</Button></span> : undefined} />;
}

export function Destinations() {
  const { can } = useSession();
  const refresh = useRefresh('service_areas');
  const [t, setT] = useState<any | null>(null);
  return (
    <>
      <List resource="service_areas" title="Destinations" description="Service areas the marketplace delivers to." rowActions={can('catalog.manage') ? (r) => <Button size="sm" variant="ghost" onClick={() => setT(r)}>{r.active ? 'Deactivate' : 'Activate'}</Button> : undefined} />
      {t && <ReasonDialog open onClose={() => setT(null)} title={`${t.active ? 'Deactivate' : 'Activate'} ${t.name}`} description={t.active ? 'Customers will no longer be able to book deliveries here.' : undefined} danger={t.active}
        onConfirm={async (reason) => { await patch(`/manage/service-areas/${t.id}`, { isActive: !t.active, reason }); await refresh(); }} />}
    </>
  );
}

export function Hotels() {
  const { can } = useSession();
  const refresh = useRefresh('hotels');
  const [open, setOpen] = useState(false);
  return (
    <>
      <List resource="hotels" title="Hotels & accommodations" description="Accommodation directory used for deliveries. Partner hotels are highlighted in the marketplace."
        actions={can('catalog.manage') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Add hotel</Button>}>
      </List>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Add hotel" initial={{ kind: 'hotel', isActive: true }}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'slug', label: 'Slug', required: true }, { key: 'kind', label: 'Type', type: 'select', required: true, options: ['hotel', 'hostel', 'resort', 'apartment', 'other'] },
          { key: 'serviceAreaId', label: 'Destination ID', required: true, hint: 'From Destinations.' }, { key: 'address', label: 'Address', required: true }, { key: 'lat', label: 'Latitude', type: 'number' }, { key: 'lng', label: 'Longitude', type: 'number' },
          { key: 'isPartner', label: 'Partner hotel', type: 'bool' }, { key: 'isActive', label: 'Active', type: 'bool' }, { key: 'description', label: 'Description', type: 'textarea' }]}
        onSubmit={async (v) => { await post('/manage/hotels', v); await refresh(); }} />
    </>
  );
}

export function HotelPipeline() {
  const { can } = useSession();
  const refresh = useRefresh('hotel_pipeline');
  const [open, setOpen] = useState(false);
  const stage = async (id: string, s: string) => { await patch(`/manage/hotel-pipeline/${id}`, { stage: s }); await refresh(); };
  return (
    <>
      <List resource="hotel_pipeline" title="Hotel partnership pipeline" description="Leads from inquiries and outreach, from first contact to signed partner."
        actions={can('vendors.manage') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Add lead</Button>}
        rowActions={can('vendors.manage') ? (r) => <Select aria-label="Stage" value={r.stage} onChange={(e) => stage(r.id, e.target.value)} className="h-7 text-xs">{['lead', 'contacted', 'negotiating', 'signed', 'lost'].map((s) => <option key={s}>{s}</option>)}</Select> : undefined} />
      <FormDialog open={open} onClose={() => setOpen(false)} title="Add hotel lead" initial={{ stage: 'lead' }}
        fields={[{ key: 'name', label: 'Hotel name', required: true }, { key: 'city', label: 'City', required: true }, { key: 'countryCode', label: 'Country code', placeholder: 'LV' },
          { key: 'contactName', label: 'Contact name' }, { key: 'contactEmail', label: 'Contact email', type: 'email' }, { key: 'stage', label: 'Stage', type: 'select', required: true, options: ['lead', 'contacted', 'negotiating', 'signed', 'lost'] }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await post('/manage/hotel-pipeline', v); await refresh(); }} />
    </>
  );
}

export const Orders = () => <List resource="orders" title="Orders" description="Every checkout. Open an order for items, payments, rentals, delivery legs, refunds and its full timeline." />;
export const Rentals = () => <List resource="rentals" title="Rentals" description="Per-vendor fulfilments with their lifecycle status. Overdue = past the end date and not yet collected." />;
export const Deliveries = () => <List resource="deliveries" title="Deliveries & collections" description="Delivery and collection legs by scheduled date." />;
export const Extensions = () => <List resource="extensions" title="Rental extensions" description="Extension requests and their payment status." />;
export const Disputes = () => <List resource="disputes" title="Disputes & incidents" description="Damage, missing items, delivery problems and billing disputes." />;
export const Tickets = () => <List resource="tickets" title="Support tickets" description="Customer and vendor support conversations from the marketplace." />;
export const Inbox = () => <List resource="inquiries" title="Inbox" description="Contact, partnership and feedback forms from roomsir.com and the marketplace." />;

export const Payments = () => <List resource="payments" title="Payments" description="Charges by provider. Stripe fees appear once recorded by the payment webhook." />;
export const Refunds = () => <List resource="refunds" title="Refunds" description="Issue refunds from the order page, so the amount is checked against the order." />;
export const Payouts = () => (
  <List resource="payouts" title="Vendor payouts" description="Transfers to vendors' Stripe accounts after a rental completes.">
    <div className="mb-4"><Note>Payout retries and manual payouts run in the marketplace worker and Stripe. A failed payout usually means the vendor's Stripe account needs attention — open the vendor to check.</Note></div>
  </List>
);
export const Commissions = () => <List resource="commissions" title="Commissions" description="Commission per fulfilment, with the rate snapshotted when the order was placed." />;
export const Deposits = () => <List resource="deposits" title="Deposits" description="Refundable deposits held and returned. Deposits are a liability, never revenue." />;

export function Expenses() {
  const { can } = useSession();
  const refresh = useRefresh('expenses');
  const [open, setOpen] = useState(false);
  const [voiding, setVoiding] = useState<any | null>(null);
  return (
    <>
      <List resource="expenses" title="Expenses" description="Operating costs entered by the team. Used for operating profit; voided entries stay visible."
        actions={can('finance.expenses') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Add expense</Button>}
        rowActions={can('finance.expenses') ? (r) => !r.voided && <Button size="sm" variant="ghost" onClick={() => setVoiding(r)}>Void</Button> : undefined} />
      <FormDialog open={open} onClose={() => setOpen(false)} title="Add expense" initial={{ category: 'software', incurredOn: new Date().toISOString().slice(0, 10), currency: 'EUR' }}
        fields={[{ key: 'category', label: 'Category', type: 'select', required: true, options: ['hosting', 'database', 'software', 'marketing', 'payment_processing', 'customer_support', 'operations', 'other'] },
          { key: 'description', label: 'Description', required: true }, { key: 'supplier', label: 'Supplier' }, { key: 'amount', label: 'Amount (EUR)', type: 'money', required: true },
          { key: 'incurredOn', label: 'Date', type: 'date', required: true }, { key: 'isRecurring', label: 'Recurring monthly', type: 'bool' }]}
        onSubmit={async (v) => { await post('/finance/expenses', v); await refresh(); }} />
      {voiding && <ReasonDialog open onClose={() => setVoiding(null)} title="Void expense" danger confirmLabel="Void" description="The entry stays in the list, marked as voided, and is excluded from totals."
        onConfirm={async (reason) => { await post(`/finance/expenses/${voiding.id}/void`, { reason }); await refresh(); }} />}
    </>
  );
}

export function Discounts() {
  const { can } = useSession();
  const refresh = useRefresh('discount_codes');
  const [open, setOpen] = useState(false);
  const toggle = async (r: any) => { await post(`/marketing/discount-codes/${r.id}/active`, { active: !r.active }); await refresh(); };
  return (
    <>
      <List resource="discount_codes" title="Discount codes" description="Promotion codes redeemable at marketplace checkout. Commission is calculated on the discounted amount."
        actions={can('marketing.manage') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New code</Button>}
        rowActions={can('marketing.manage') ? (r) => <Button size="sm" variant="ghost" onClick={() => toggle(r)}>{r.active ? 'Disable' : 'Enable'}</Button> : undefined} />
      <FormDialog open={open} onClose={() => setOpen(false)} title="New discount code" initial={{ kind: 'percent', isActive: true, currency: 'EUR' }}
        description="For a percentage code, enter the percent in Value. For a fixed code, enter the amount in cents."
        fields={[{ key: 'code', label: 'Code', required: true, placeholder: 'SUMMER10' }, { key: 'kind', label: 'Type', type: 'select', required: true, options: ['percent', 'fixed'] },
          { key: 'value', label: 'Value (% or cents)', type: 'number', required: true }, { key: 'minSubtotal', label: 'Minimum subtotal (EUR)', type: 'money' }, { key: 'maxDiscount', label: 'Maximum discount (EUR)', type: 'money' },
          { key: 'maxRedemptions', label: 'Total redemptions limit', type: 'number' }, { key: 'perUserLimit', label: 'Per-customer limit', type: 'number' },
          { key: 'startsAt', label: 'Starts', type: 'datetime' }, { key: 'endsAt', label: 'Ends', type: 'datetime' }, { key: 'description', label: 'Internal description', type: 'textarea' }, { key: 'isActive', label: 'Active', type: 'bool' }]}
        onSubmit={async (v) => { await post('/marketing/discount-codes', v); await refresh(); }} />
    </>
  );
}

export function CampaignSetup() {
  const { can } = useSession();
  const refresh = useRefresh('campaigns');
  const [open, setOpen] = useState(false);
  const [spend, setSpend] = useState<any | null>(null);
  return (
    <>
      <List resource="campaigns" title="Campaign setup" description="Define campaigns and their UTM tags, then enter daily spend so ROAS and CAC can be calculated. Results are on Analytics → Campaigns."
        actions={can('marketing.manage') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New campaign</Button>}
        rowActions={can('marketing.manage') ? (r) => <Button size="sm" variant="ghost" onClick={() => setSpend(r)}>Enter spend</Button> : undefined} />
      <FormDialog open={open} onClose={() => setOpen(false)} title="New campaign" initial={{ status: 'active' }}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'channel', label: 'Channel', required: true, placeholder: 'meta, google_ads, newsletter…' }, { key: 'utmSource', label: 'utm_source' }, { key: 'utmMedium', label: 'utm_medium' },
          { key: 'utmCampaign', label: 'utm_campaign', hint: 'Must match the links you publish.' }, { key: 'status', label: 'Status', type: 'select', required: true, options: ['planned', 'active', 'paused', 'ended'] },
          { key: 'startsOn', label: 'Start date', type: 'date' }, { key: 'endsOn', label: 'End date', type: 'date' }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await post('/marketing/campaigns', v); await refresh(); }} />
      {spend && <FormDialog open onClose={() => setSpend(null)} title={`Spend · ${spend.name}`} initial={{ day: new Date().toISOString().slice(0, 10) }} description="One row per day; entering a day again replaces it. Use the ad platform's reported numbers."
        fields={[{ key: 'day', label: 'Day', type: 'date', required: true }, { key: 'spend', label: 'Spend (EUR)', type: 'money', required: true }, { key: 'impressions', label: 'Impressions', type: 'number' }, { key: 'clicks', label: 'Clicks', type: 'number' }]}
        onSubmit={async (v) => { await put(`/marketing/campaigns/${spend.id}/metrics`, v); await refresh(); }} />}
    </>
  );
}

export function Collections() {
  const { can } = useSession();
  const refresh = useRefresh('collections');
  return <List resource="collections" title="Collections & featured" description="Curated product collections shown in the marketplace."
    rowActions={can('marketing.manage') ? (r) => <Button size="sm" variant="ghost" onClick={async () => { await post(`/marketing/collections/${r.id}/active`, { active: !r.active }); await refresh(); }}>{r.active ? 'Hide' : 'Show'}</Button> : undefined} />;
}

export function Announcements() {
  const { can } = useSession();
  const refresh = useRefresh('announcements');
  const [open, setOpen] = useState(false);
  return (
    <>
      <List resource="announcements" title="Marketplace announcements" description="Promotional banners in the marketplace, optionally limited to one destination and a time window."
        actions={can('content.publish') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New announcement</Button>}
        rowActions={can('content.publish') ? (r) => <Button size="sm" variant="ghost" onClick={async () => { await post(`/marketing/announcements/${r.id}/active`, { active: !r.active }); await refresh(); }}>{r.active ? 'Turn off' : 'Turn on'}</Button> : undefined} />
      <FormDialog open={open} onClose={() => setOpen(false)} title="New announcement" initial={{ isActive: true }}
        fields={[{ key: 'title', label: 'Title', required: true }, { key: 'body', label: 'Text', type: 'textarea' }, { key: 'ctaLabel', label: 'Button label' }, { key: 'ctaLink', label: 'Button link', hint: 'A site path (/…) or https link.' },
          { key: 'startsAt', label: 'Starts', type: 'datetime' }, { key: 'endsAt', label: 'Ends', type: 'datetime' }, { key: 'isActive', label: 'Active', type: 'bool' }]}
        onSubmit={async (v) => { await post('/marketing/announcements', v); await refresh(); }} />
    </>
  );
}

export const Emails = () => <List resource="emails" title="Email log" description="Transactional emails sent by the marketplace. 'Logged' means no email provider was configured, so the email was not delivered." />;
export const Audit = () => <List resource="audit" title="Audit log" description="Every change made in the Control Center: who, what, when, from where, and why. Append-only — it cannot be edited or deleted, even by owners." />;

export function Privacy() {
  const refresh = useRefresh('privacy_requests');
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<any | null>(null);
  return (
    <>
      <List resource="privacy_requests" title="Privacy & GDPR" description="Data subject requests with their one-month deadline. Exports include the person's records; deletions are carried out in the marketplace."
        actions={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Log request</Button>}
        rowActions={(r) => <span className="flex gap-1">
          {['access', 'export'].includes(r.kind) && <button type="button" className="inline-flex h-8 items-center px-2.5 text-[13px] text-muted hover:text-ink" onClick={() => download(`/manage/privacy-requests/${r.id}/export`).catch((e) => alert(e.message))}>Export data</button>}
          <Button size="sm" variant="ghost" onClick={() => setStatus(r)}>Update</Button></span>}>
        <div className="grid md:grid-cols-2 gap-4 mb-4">
          <ResourceTable resource="consents" compact title="Recent consent records" />
          <ResourceTable resource="legal_documents" compact title="Legal documents" />
        </div>
      </List>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Log a privacy request" initial={{ kind: 'access' }}
        fields={[{ key: 'email', label: 'Requester email', type: 'email', required: true }, { key: 'kind', label: 'Request type', type: 'select', required: true, options: ['access', 'export', 'deletion', 'rectification', 'restriction', 'objection'] }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await post('/manage/privacy-requests', v); await refresh(); }} />
      {status && <FormDialog open onClose={() => setStatus(null)} title="Update request" initial={{ status: status.status }}
        fields={[{ key: 'status', label: 'Status', type: 'select', required: true, options: ['received', 'verifying', 'in_progress', 'completed', 'rejected'] }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await patch(`/manage/privacy-requests/${status.id}`, v); await refresh(); }} />}
    </>
  );
}

export function Explorer() {
  const [r, setR] = useState('customers');
  const opts = ['customers', 'vendors', 'products', 'categories', 'hotels', 'service_areas', 'reviews', 'orders', 'rentals', 'deliveries', 'extensions', 'disputes', 'tickets', 'inquiries', 'hotel_pipeline', 'payments', 'refunds', 'payouts', 'commissions', 'deposits', 'expenses', 'discount_codes', 'campaigns', 'collections', 'announcements', 'emails', 'workflows', 'webhooks', 'audit', 'marketplace_audit', 'consents', 'privacy_requests', 'legal_documents', 'analytics_events'];
  return (
    <>
      <PageHeader title="Data explorer" description={<>Browse any table through the declared, permission-checked registry. Read-only: there is no SQL console, password hashes and tokens are never returned, and exports are audited. <Link className="text-accent" to="/system/database">Database health →</Link></>}
        actions={<Select aria-label="Table" value={r} onChange={(e) => setR(e.target.value)}>{opts.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}</Select>} />
      <ResourceTable key={r} resource={r} />
    </>
  );
}
