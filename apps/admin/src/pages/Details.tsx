import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, LogOut, Undo2 } from 'lucide-react';
import { api, appUrl, patch, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { bps, date, dateTime, humanize, money, num } from '@/lib/format';
import { DataTable } from '@/components/DataTable';
import { History, Notes } from '@/components/RecordDrawer';
import { TrendChart } from '@/components/charts';
import { FormDialog } from '@/components/FormDialog';
import { Badge, Button, Card, Dialog, ErrorState, Field, Input, KV, Loading, Note, PageHeader, ReasonDialog, Select, Stat, Status, Textarea } from '@/components/ui';

function useDetail(path: string) {
  return useQuery({ queryKey: ['detail', path], queryFn: () => api(path) });
}
function Shell({ q, back, children }: { q: { isLoading: boolean; isError: boolean; error: unknown; data?: any }; back: [string, string]; children: (d: any) => ReactNode }) {
  return (
    <>
      <Link to={back[0]} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink mb-3"><ArrowLeft className="h-3.5 w-3.5" />{back[1]}</Link>
      {q.isLoading ? <Loading rows={10} /> : q.isError ? <ErrorState error={q.error} /> : children(q.data)}
    </>
  );
}
const Two = ({ children }: { children: ReactNode }) => <div className="grid gap-4 xl:grid-cols-[1fr_380px] items-start">{children}</div>;
const Col = ({ children }: { children: ReactNode }) => <div className="space-y-4 min-w-0">{children}</div>;

/** Assignment and priority for any case. Assigning to others needs the team list (team.view); everyone can take a case. */
function CaseMeta({ entity, id, assigned, priority, onChange }: { entity: string; id: string; assigned: string | null; priority: string | null; onChange: () => void }) {
  const { session, can } = useSession();
  const team = useQuery({ queryKey: ['team'], queryFn: () => api('/team'), enabled: can('team.view') });
  if (!can('support.manage')) return null;
  const set = async (b: Record<string, unknown>) => { await post(`/manage/cases/${entity}/${id}/assign`, b); onChange(); };
  return (
    <Card title="Case handling">
      <div className="space-y-3">
        <Field label="Assigned to">{(fid) => team.data ? (
          <Select id={fid} className="w-full" value={assigned ?? ''} onChange={(e) => set({ assignedTo: e.target.value || null })}>
            <option value="">Unassigned</option>{team.data.members.filter((m: any) => m.status === 'active').map((m: any) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
          </Select>
        ) : <div className="flex items-center gap-2 text-sm">{assigned === session?.admin?.id ? 'You' : assigned ? 'Someone else' : 'Unassigned'}<Button size="sm" onClick={() => set({ assignedTo: session?.admin?.id })}>Assign to me</Button></div>}</Field>
        <Field label="Priority">{(fid) => <Select id={fid} className="w-full" value={priority ?? 'normal'} onChange={(e) => set({ priority: e.target.value })}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}</Select>}</Field>
      </div>
    </Card>
  );
}

// ───────────────────────── Order ─────────────────────────
export function OrderDetail() {
  const { id } = useParams();
  const path = `/manage/orders/${id}`;
  const q = useDetail(path);
  const qc = useQueryClient();
  const { can } = useSession();
  const refresh = () => qc.invalidateQueries({ queryKey: ['detail', path] });
  const [transition, setTransition] = useState<{ f: any; to: string } | null>(null);
  const [refund, setRefund] = useState(false);
  return (
    <Shell q={q} back={['/orders', 'Orders']}>
      {(d) => {
        const o = d.order;
        const refundable = o.total - o.amount_refunded;
        return (
          <>
            <PageHeader eyebrow={`Order · ${dateTime(o.created_at)}`} title={o.number} description={<span className="inline-flex flex-wrap items-center gap-2"><Status value={o.payment_status} /><span>{o.area_name}</span>{o.payment_provider === 'dev' && <Badge tone="warn">Development payment</Badge>}</span>}
              actions={can('finance.refund') && ['paid', 'partially_refunded'].includes(o.payment_status) && <Button icon={<Undo2 className="h-4 w-4" />} onClick={() => setRefund(true)}>Refund…</Button>} />
            <Two>
              <Col>
                {d.fulfillments.map((f: any) => (
                  <Card key={f.id} title={<span className="flex items-center gap-2">{f.vendor_name} <Status value={f.status} /></span>} subtitle={`${date(f.start_date)} → ${date(f.end_date)}`}
                    action={can('orders.manage') && f.allowedTransitions.length > 0 && (
                      <Select aria-label="Change rental status" value="" onChange={(e) => e.target.value && setTransition({ f, to: e.target.value })} className="h-8 text-xs">
                        <option value="">Change status…</option>{f.allowedTransitions.map((t: string) => <option key={t} value={t}>{humanize(t)}</option>)}
                      </Select>
                    )}>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4">
                      <Stat label="Rental (net)" value={money(f.rental_net)} /><Stat label="Delivery" value={money(f.delivery_fee)} /><Stat label="Deposit" value={money(f.deposit)} />
                      <Stat label={`Commission (${bps(f.snap_rate ?? f.commission_bps)})`} value={money(f.commission)} /><Stat label="Vendor earnings" value={money(f.vendor_earnings)} />
                    </div>
                    <DataTable rows={d.items.filter((i: any) => i.fulfillment_id === f.id)} columns={['product_name', 'quantity', 'days', 'plan', 'unit_price', 'quantity_discount', 'rental_net', 'deposit']} />
                  </Card>
                ))}
                <Card title="Timeline"><ol className="relative border-l border-line ml-1.5 space-y-3">{d.events.map((e: any, i: number) => (
                  <li key={i} className="pl-4 text-[13px]"><span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-soft ring-2 ring-surface" />
                    <p><span className="font-medium">{e.kind === 'status' ? `${humanize(e.from_status ?? 'new')} → ${humanize(e.to_status)}` : humanize(e.kind)}</span> <span className="text-faint">· {e.actor_type} · {dateTime(e.created_at)}</span></p>
                    {e.note && <p className="text-xs text-muted">{e.note}</p>}</li>))}</ol></Card>
                <Card title="Payments"><DataTable rows={d.payments} columns={['created_at', 'kind', 'provider', 'status', 'amount', 'processing_fee']} /></Card>
                <Card title="Delivery legs"><DataTable rows={d.deliveries} columns={['kind', 'scheduled_date', 'window_start', 'window_end', 'status', 'completed_at']} empty="No delivery legs." /></Card>
                {d.refunds.length > 0 && <Card title="Refunds"><DataTable rows={d.refunds} columns={['created_at', 'amount', 'deposit_portion', 'status', 'reason']} /></Card>}
                {d.payouts.length > 0 && <Card title="Vendor payouts"><DataTable rows={d.payouts} columns={['amount', 'status', 'scheduled_for', 'paid_at']} /></Card>}
                {d.extensions.length > 0 && <Card title="Extensions"><DataTable rows={d.extensions} /></Card>}
                {d.disputes.length > 0 && <Card title="Disputes"><DataTable rows={d.disputes} columns={['kind', 'status', 'created_at']} /></Card>}
              </Col>
              <Col>
                <Card title="Summary"><KV items={[
                  ['Rental subtotal', money(o.rental_subtotal)], ['Discounts', money(o.quantity_discounts + o.promo_discount)], ['Delivery', money(o.delivery_fees)], ['Tax', money(o.tax)],
                  ['Deposits', money(o.deposits)], ['Total charged', <b key="t">{money(o.total)}</b>], ['Refunded', money(o.amount_refunded)], ['Roomsir revenue', money(o.platform_revenue)],
                ]} /></Card>
                <Card title="Customer & delivery"><KV items={[
                  ['Customer', o.user_id ? <Link className="text-accent" to={`/customers/${o.user_id}`}>{o.customer_name ?? 'Open profile'}</Link> : `${o.customer_name ?? 'Guest'} (guest)`],
                  ['Email', o.customer_email], ['Phone', o.customer_phone], ['Accommodation', o.hotel_name ?? o.accommodation_name], ['Address', o.delivery_address], ['Room', o.room_number], ['Dates', `${date(o.start_date)} → ${date(o.end_date)}`],
                ]} /></Card>
                <Notes entity="orders" id={o.id} notes={d.notes} invalidate={['detail', path]} />
                <History rows={d.history} />
              </Col>
            </Two>
            {transition && <ReasonDialog open onClose={() => setTransition(null)} title={`Move rental to “${humanize(transition.to)}”`} danger={transition.to === 'cancelled'}
              description={<>This calls the marketplace, which applies its own rules (notifications, inventory, payouts) exactly as if done in the marketplace admin. {transition.to === 'cancelled' && 'Cancelling does not refund automatically — issue a refund separately.'}</>}
              onConfirm={async (reason) => { await post(`/manage/fulfillments/${transition.f.id}/status`, { to: transition.to, reason, confirm: true }); await refresh(); }} />}
            {refund && <RefundDialog order={o} fulfillments={d.fulfillments} max={refundable} onClose={() => setRefund(false)} onDone={refresh} />}
          </>
        );
      }}
    </Shell>
  );
}

function RefundDialog({ order, fulfillments, max, onClose, onDone }: { order: any; fulfillments: any[]; max: number; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [deposit, setDeposit] = useState('');
  const [f, setF] = useState('');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const cents = Math.round(Number(amount.replace(',', '.')) * 100) || 0;
  const dep = Math.round(Number(deposit.replace(',', '.')) * 100) || 0;
  const valid = cents > 0 && cents <= max && dep <= cents && reason.trim().length >= 5 && confirm === order.number;
  const go = async () => {
    setBusy(true); setErr(null);
    try { await post(`/finance/orders/${order.id}/refund`, { amount: cents, depositPortion: dep, fulfillmentId: f || undefined, reason, idempotencyKey: key, confirm: true }); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open title={`Refund ${order.number}`} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!valid} loading={busy} onClick={go}>Refund {cents ? money(cents) : ''}</Button></>}>
      <Note tone="warn">Refunds are sent to Stripe through the marketplace and cannot be undone. Up to {money(max)} remains refundable.</Note>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (EUR)">{(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Field label="Of which deposit (EUR)" hint="Deposit refunds don't reverse commission.">{(id) => <Input id={id} inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />}</Field>
      </div>
      <Field label="Rental (optional)">{(id) => <Select id={id} className="w-full" value={f} onChange={(e) => setF(e.target.value)}><option value="">Whole order</option>{fulfillments.map((x) => <option key={x.id} value={x.id}>{x.vendor_name}</option>)}</Select>}</Field>
      <Field label="Reason (shown in the audit log and to finance)">{(id) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      <Field label={`Type the order number (${order.number}) to confirm`}>{(id) => <Input id={id} value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
      {err && <p className="text-sm text-bad">{err}</p>}
    </Dialog>
  );
}
// ───────────────────────── Customer ─────────────────────────
export function CustomerDetail() {
  const { id } = useParams();
  const path = `/manage/customers/${id}`;
  const q = useDetail(path);
  const { can } = useSession();
  const [signOut, setSignOut] = useState(false);
  return (
    <Shell q={q} back={['/customers', 'Customers']}>
      {(d) => {
        const u = d.customer;
        return (
          <>
            <PageHeader eyebrow={`Customer since ${date(u.created_at)}`} title={u.full_name || 'Unnamed customer'} description={<span className="inline-flex gap-2 items-center">{u.email}{u.deleted_at ? <Badge tone="bad">Deleted</Badge> : u.email_verified_at ? <Badge tone="ok">Verified</Badge> : <Badge tone="warn">Unverified</Badge>}{u.roles?.map((r: string) => <Badge key={r}>{r}</Badge>)}</span>}
              actions={can('customers.manage') && <Button icon={<LogOut className="h-4 w-4" />} onClick={() => setSignOut(true)}>Sign out everywhere</Button>} />
            <Two>
              <Col>
                <Card><div className="grid grid-cols-2 md:grid-cols-4 gap-4"><Stat label="Bookings" value={num(d.stats?.bookings)} /><Stat label="Total spent" value={money(d.stats?.spent)} /><Stat label="Refunded" value={money(d.stats?.refunded)} /><Stat label="Active sessions" value={num(d.sessions?.active)} hint={d.sessions?.last_seen ? `Last seen ${dateTime(d.sessions.last_seen)}` : undefined} /></div></Card>
                <Card title="Orders"><DataTable rows={d.orders} columns={['number', 'payment_status', 'statuses', 'total', 'start_date', 'end_date', 'created_at']} onRow={(r) => (location.href = appUrl(`/orders/${r.id}`))} empty="No orders." /></Card>
                <Card title="Support tickets"><DataTable rows={d.tickets} empty="None." /></Card>
                <Card title="Disputes"><DataTable rows={d.disputes} empty="None." /></Card>
                <Card title="Refunds"><DataTable rows={d.refunds} empty="None." /></Card>
                <Card title="Recent marketplace activity"><DataTable rows={d.activity} empty="No tracked activity (or analytics declined)." /></Card>
              </Col>
              <Col>
                <Card title="Profile"><KV items={[['Phone', u.phone], ['Language', u.locale], ['Currency', u.currency], ['Marketing emails', u.marketing_opt_in ? 'Opted in' : 'No'], ['Analytics consent', u.analytics_consent == null ? 'Not asked' : u.analytics_consent ? 'Granted' : 'Declined'],
                  ['Acquisition', d.acquisition ? Object.entries(d.acquisition).map(([k, v]) => `${k}: ${v}`).join(' · ') : 'Unknown'], ['Vendor member of', d.vendors?.length ? d.vendors.map((v: any) => <Link key={v.id} className="text-accent mr-2" to={`/vendors/${v.id}`}>{v.name}</Link>) : null]]} /></Card>
                <Card title="Consent history"><DataTable rows={d.consents} empty="None recorded." /></Card>
                {d.privacy?.length > 0 && <Card title="Privacy requests"><DataTable rows={d.privacy} /></Card>}
                <Notes entity="users" id={u.id} notes={d.notes} invalidate={['detail', path]} />
                <History rows={d.history} />
              </Col>
            </Two>
            <ReasonDialog open={signOut} onClose={() => setSignOut(false)} title="Sign this customer out everywhere" description="Ends all of their marketplace sessions. Use when an account may be compromised."
              onConfirm={async (reason) => { await post(`/manage/customers/${u.id}/sign-out`, { reason }); await q.refetch(); }} />
          </>
        );
      }}
    </Shell>
  );
}

// ───────────────────────── Vendor ─────────────────────────
export function VendorDetail() {
  const { id } = useParams();
  const path = `/manage/vendors/${id}`;
  const q = useDetail(path);
  const qc = useQueryClient();
  const { can } = useSession();
  const refresh = () => qc.invalidateQueries({ queryKey: ['detail', path] });
  const [decision, setDecision] = useState<string | null>(null);
  const [commission, setCommission] = useState(false);
  return (
    <Shell q={q} back={['/vendors', 'Vendors']}>
      {(d) => {
        const v = d.vendor;
        const p = d.performance ?? {};
        return (
          <>
            <PageHeader eyebrow="Vendor" title={v.name} description={<span className="inline-flex gap-2 items-center"><Status value={v.status} />{v.is_demo && <Badge tone="warn">Demo</Badge>}<span>Commission {bps(v.commission_bps)}</span></span>}
              actions={can('vendors.manage') && <>
                {['pending', 'under_review', 'rejected', 'suspended'].includes(v.status) && <Button variant="primary" onClick={() => setDecision('approved')}>Approve</Button>}
                {['pending'].includes(v.status) && <Button onClick={() => setDecision('under_review')}>Mark under review</Button>}
                {['pending', 'under_review'].includes(v.status) && <Button onClick={() => setDecision('rejected')}>Reject</Button>}
                {v.status === 'approved' && <Button variant="danger" onClick={() => setDecision('suspended')}>Suspend</Button>}
                <Button onClick={() => setCommission(true)}>Change commission</Button>
              </>} />
            <Two>
              <Col>
                <Card><div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Stat label="Paid orders" value={num(p.orders)} /><Stat label="Gross (vendor side)" value={money(p.gross)} /><Stat label="Commission" value={money(p.commission)} /><Stat label="Earnings" value={money(p.earnings)} />
                  <Stat label="Completed" value={num(p.completed)} /><Stat label="Cancelled" value={num(p.cancelled)} tone={p.cancelled ? 'warn' : undefined} /><Stat label="Hours to confirm" value={p.hours_to_confirm ?? '—'} /><Stat label="On-time deliveries" value={p.delivered ? `${p.on_time}/${p.delivered}` : '—'} />
                  <Stat label="Payouts due" value={money(p.payouts_due)} /><Stat label="Payouts paid" value={money(p.payouts_paid)} /><Stat label="Disputes" value={num(p.disputes)} /><Stat label="Rating" value={p.rating ?? '—'} />
                </div></Card>
                <Card title="Monthly gross"><TrendChart data={(d.monthly ?? []).map((m: any) => ({ t: m.month, v: m.gross }))} fmt="money" bucket="month" height={180} /></Card>
                <Card title="Products"><DataTable rows={d.products} onRow={(r) => (location.href = appUrl(`/products/${r.id}`))} empty="No products." /></Card>
                <Card title="Change requests" subtitle="Changes to approved business details need review.">
                  <DataTable rows={d.changeRequests} render={{ changes: (r) => <code className="text-[11px]">{JSON.stringify(r.changes)}</code> }} empty="None."
                    columns={['created_at', 'status', 'changes', 'review_note']} onRow={can('vendors.manage') ? async (r) => { if (r.status !== 'pending') return; const ok = confirm('Approve this change request? Cancel to reject.'); await post(`/manage/vendor-change-requests/${r.id}/decision`, { approve: ok }); await refresh(); } : undefined} />
                </Card>
              </Col>
              <Col>
                <Card title="Business"><KV items={[['Legal name', v.legal_name], ['Registration no.', v.registration_number], ['VAT', v.vat_number], ['Contact', v.contact_email], ['Phone', v.contact_phone], ['Website', v.website],
                  ['Areas', (v.areas ?? []).join(', ')], ['Categories', (v.categories ?? []).join(', ')], ['Stripe', v.stripe_account_id ? <span key="s">{v.stripe_status ?? 'connected'} <a className="text-accent inline-flex items-center gap-0.5" href={`https://dashboard.stripe.com/connect/accounts/${v.stripe_account_id}`} target="_blank" rel="noreferrer noopener">open <ExternalLink className="h-3 w-3" /></a></span> : 'Not connected'], ['Applied', dateTime(v.submitted_at)]]} /></Card>
                <Card title="Team"><DataTable rows={d.members} /></Card>
                <Card title="Documents" subtitle="Stored privately in the marketplace."><DataTable rows={d.documents} columns={['mime', 'size_bytes', 'created_at']} empty="No documents uploaded." /></Card>
                <Notes entity="vendor_profiles" id={v.id} notes={d.notes} invalidate={['detail', path]} />
                <History rows={d.history} />
              </Col>
            </Two>
            {decision && <ReasonDialog open onClose={() => setDecision(null)} title={`${humanize(decision)}: ${v.name}`} requireReason={['rejected', 'suspended'].includes(decision)} danger={['rejected', 'suspended'].includes(decision)}
              description="Applied through the marketplace, which sends the vendor its usual notification." onConfirm={async (reason) => { await post(`/manage/vendors/${v.id}/decision`, { status: decision, reason: reason || undefined }); await refresh(); }} />}
            {commission && <FormDialog open onClose={() => setCommission(false)} title="Change commission" initial={{ rate: String(v.commission_bps / 100) }} description="Applies to new orders only; existing orders keep their snapshotted rate."
              fields={[{ key: 'rate', label: 'Commission (%)', type: 'percentBps', required: true }, { key: 'reason', label: 'Reason', required: true }]}
              onSubmit={async (x) => { await post(`/manage/vendors/${v.id}/commission`, { commissionBps: x.rate, reason: x.reason }); await refresh(); }} />}
          </>
        );
      }}
    </Shell>
  );
}

// ───────────────────────── Product ─────────────────────────
export function ProductDetail() {
  const { id } = useParams();
  const path = `/manage/products/${id}`;
  const q = useDetail(path);
  const qc = useQueryClient();
  const { can } = useSession();
  const [act, setAct] = useState<Record<string, unknown> | null>(null);
  return (
    <Shell q={q} back={['/products', 'Products']}>
      {(d) => {
        const p = d.product;
        return (
          <>
            <PageHeader eyebrow={<Link to={`/vendors/${p.vendor_id}`} className="hover:text-ink">{p.vendor_name}</Link>} title={p.name} description={<span className="inline-flex gap-2"><Status value={p.status} />{p.is_featured && <Badge tone="info">Featured</Badge>}</span>}
              actions={can('catalog.manage') && <>
                {p.status !== 'active' && p.status !== 'archived' && <Button variant="primary" onClick={() => setAct({ status: 'active' })}>Approve / activate</Button>}
                {p.status === 'pending_review' && <Button onClick={() => setAct({ status: 'rejected' })}>Reject</Button>}
                {p.status === 'active' && <Button onClick={() => setAct({ status: 'paused' })}>Pause</Button>}
                <Button onClick={() => setAct({ featured: !p.is_featured })}>{p.is_featured ? 'Unfeature' : 'Feature'}</Button>
              </>} />
            <Two>
              <Col>
                {d.images.length > 0 && <div className="flex gap-2 overflow-x-auto">{d.images.map((i: any) => <img key={i.url} src={i.url} alt={i.alt ?? ''} className="h-40 rounded-xl border border-line object-cover" loading="lazy" referrerPolicy="no-referrer" />)}</div>}
                <Card title="Description"><p className="text-sm whitespace-pre-wrap text-muted">{p.description || 'No description.'}</p></Card>
                <Card><div className="grid grid-cols-2 md:grid-cols-4 gap-4"><Stat label="Daily price" value={money(p.daily_price)} /><Stat label="Deposit" value={money(p.deposit)} /><Stat label="Quantity" value={num(p.total_quantity)} /><Stat label="Rating" value={p.rating_avg ?? '—'} />
                  <Stat label="Bookings" value={num(d.sales?.bookings)} /><Stat label="Rental revenue (gross)" value={money(d.sales?.gross)} /><Stat label="Avg. rental" value={d.sales?.avg_days ? `${d.sales.avg_days} days` : '—'} /><Stat label="Min. days" value={num(p.min_rental_days)} /></div></Card>
                <Card title="Upcoming reservations"><DataTable rows={d.reservations} empty="None." /></Card>
                <Card title="Availability blocks"><DataTable rows={d.blocks} empty="None." /></Card>
                <Card title="Reviews"><DataTable rows={d.reviews} empty="No reviews." /></Card>
              </Col>
              <Col>
                <Card title="Listing"><KV items={[['Slug', p.slug], ['Condition', humanize(p.condition)], ['Categories', d.categories.map((c: any) => c.name).join(', ')], ['Destinations', d.areas.map((a: any) => a.name).join(', ')], ['Hotels', d.hotels.map((h: any) => h.name).join(', ') || 'Any'], ['Published', dateTime(p.published_at)]]} /></Card>
                <Notes entity="products" id={p.id} notes={d.notes} invalidate={['detail', path]} />
                <History rows={d.history} />
              </Col>
            </Two>
            {act && <ReasonDialog open onClose={() => setAct(null)} title="Update product" requireReason={act.status === 'rejected' || act.status === 'paused'} description={`Set ${Object.entries(act).map(([k, v]) => `${k} → ${v}`).join(', ')}.`}
              onConfirm={async (reason) => { await post(`/manage/products/${p.id}/moderate`, { ...act, reason: reason || undefined }); await qc.invalidateQueries({ queryKey: ['detail', path] }); }} />}
          </>
        );
      }}
    </Shell>
  );
}

// ───────────────────────── Dispute / ticket / inquiry ─────────────────────────
function Thread({ messages }: { messages: any[] }) {
  if (!messages?.length) return <p className="text-xs text-faint">No messages.</p>;
  return (
    <ol className="space-y-3">{messages.map((m, i) => (
      <li key={i} className={`rounded-xl p-3 text-sm ${m.author_role === 'support' || m.author_role === 'admin' ? 'bg-accent/8 ml-8' : 'bg-raised mr-8'}`}>
        <p className="text-[11px] text-faint mb-1">{m.author ?? humanize(m.author_role)} · {dateTime(m.created_at)}</p><p className="whitespace-pre-wrap">{m.body}</p>
      </li>))}</ol>
  );
}

export function DisputeDetail() {
  const { id } = useParams();
  const path = `/manage/disputes/${id}`;
  const q = useDetail(path);
  const qc = useQueryClient();
  const { can } = useSession();
  const [status, setStatus] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['detail', path] });
  return (
    <Shell q={q} back={['/operations/disputes', 'Disputes']}>
      {(d) => {
        const x = d.dispute;
        return (
          <>
            <PageHeader eyebrow={`Dispute · ${dateTime(x.created_at)}`} title={`${humanize(x.kind)} on ${x.number}`} description={<span className="inline-flex gap-2"><Status value={x.status} /><span>Opened by {x.opened_by}</span>{x.vendor_name && <span>· {x.vendor_name}</span>}</span>}
              actions={can('support.manage') && x.status !== 'resolved' && x.status !== 'rejected' && <>
                {x.status === 'open' && <Button onClick={() => setStatus('under_review')}>Start review</Button>}
                <Button variant="primary" onClick={() => setStatus('resolved')}>Resolve</Button><Button onClick={() => setStatus('rejected')}>Reject</Button></>} />
            <Two>
              <Col>
                <Card title="Description"><p className="text-sm whitespace-pre-wrap">{x.description}</p>{x.resolution && <><p className="text-xs text-faint mt-4">Resolution</p><p className="text-sm">{x.resolution}</p></>}</Card>
                <Card title="Conversation"><Thread messages={d.messages} /></Card>
                <Note>Money outcomes (refunds, deposit retention) are handled on <Link className="text-accent" to={`/orders/${x.order_id}`}>the order</Link>.</Note>
              </Col>
              <Col>
                <CaseMeta entity="dispute" id={x.id} assigned={x.assigned_to} priority={x.priority} onChange={refresh} />
                <Notes entity="disputes" id={x.id} notes={d.notes} invalidate={['detail', path]} />
                <History rows={d.history} />
              </Col>
            </Two>
            {status && <FormDialog open onClose={() => setStatus(null)} title={humanize(status)} fields={status === 'under_review' ? [] : [{ key: 'resolution', label: 'Resolution', type: 'textarea', required: true }]}
              onSubmit={async (v) => { await post(`/manage/disputes/${x.id}/status`, { status, ...v }); await refresh(); }} submitLabel="Confirm" />}
          </>
        );
      }}
    </Shell>
  );
}

export function TicketDetail() {
  const { id } = useParams();
  const path = `/manage/tickets/${id}`;
  const q = useDetail(path);
  const qc = useQueryClient();
  const { can } = useSession();
  const [reply, setReply] = useState('');
  const [st, setSt] = useState('pending');
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['detail', path] });
  return (
    <Shell q={q} back={['/operations/support', 'Support tickets']}>
      {(d) => {
        const t = d.ticket;
        return (
          <>
            <PageHeader eyebrow={`Ticket · ${dateTime(t.created_at)}`} title={t.subject} description={<span className="inline-flex gap-2"><Status value={t.status} />{t.user_name && <span>{t.user_name} ({t.user_email})</span>}{t.vendor_name && <span>· {t.vendor_name}</span>}</span>} />
            <Two>
              <Col>
                <Card title="Conversation"><Thread messages={d.messages} /></Card>
                {can('support.manage') && (
                  <Card title="Reply" subtitle="Sent as Roomsir support; the customer sees it in the marketplace.">
                    <div className="space-y-3">
                      <Textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Reply" />
                      <div className="flex items-center gap-2 justify-end">
                        <Select aria-label="Status after reply" value={st} onChange={(e) => setSt(e.target.value)}>{['open', 'pending', 'resolved', 'closed'].map((s) => <option key={s} value={s}>Then: {s}</option>)}</Select>
                        <Button variant="primary" loading={busy} disabled={!reply.trim()} onClick={async () => { setBusy(true); try { await post(`/manage/tickets/${t.id}/reply`, { body: reply, status: st }); setReply(''); await refresh(); } finally { setBusy(false); } }}>Send reply</Button>
                      </div>
                    </div>
                  </Card>
                )}
              </Col>
              <Col>
                <Card title="Context"><KV items={[['Order', t.order_id ? <Link className="text-accent" to={`/orders/${t.order_id}`}>{t.order_number}</Link> : null], ['Customer', t.user_id ? <Link className="text-accent" to={`/customers/${t.user_id}`}>{t.user_name}</Link> : null], ['Vendor', t.vendor_id ? <Link className="text-accent" to={`/vendors/${t.vendor_id}`}>{t.vendor_name}</Link> : null]]} /></Card>
                <CaseMeta entity="support_ticket" id={t.id} assigned={t.assigned_to} priority={t.priority} onChange={refresh} />
                <Notes entity="support_tickets" id={t.id} notes={d.notes} invalidate={['detail', path]} />
              </Col>
            </Two>
          </>
        );
      }}
    </Shell>
  );
}

export function InquiryDetail() {
  const { id } = useParams();
  const path = `/manage/inquiries/${id}`;
  const q = useDetail(path);
  const qc = useQueryClient();
  const { can, session } = useSession();
  const [pipe, setPipe] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['detail', path] });
  return (
    <Shell q={q} back={['/inbox', 'Inbox']}>
      {(d) => {
        const i = d.inquiry;
        return (
          <>
            <PageHeader eyebrow={`${humanize(i.kind)} · from ${i.source === 'marketing' ? 'roomsir.com' : i.source} · ${dateTime(i.created_at)}`} title={i.subject || `${i.name}${i.company ? ` · ${i.company}` : ''}`} description={<Status value={i.status} />}
              actions={<>
                {can('support.manage') && <Select aria-label="Status" value={i.status} onChange={async (e) => { await patch(`/manage/inquiries/${i.id}`, { status: e.target.value }); await refresh(); }}>{['new', 'in_progress', 'waiting', 'resolved', 'archived'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select>}
                {can('support.manage') && !i.assigned_to && <Button onClick={async () => { await patch(`/manage/inquiries/${i.id}`, { assignedTo: session?.admin?.id }); await refresh(); }}>Assign to me</Button>}
                {can('vendors.manage') && i.kind === 'hotel_partnership' && <Button variant="primary" onClick={() => setPipe(true)}>Add to hotel pipeline</Button>}
                {i.email && !i.email.includes('•') && <a className="inline-flex h-9 items-center rounded-lg border border-line px-3.5 text-sm hover:bg-raised" href={`mailto:${i.email}?subject=${encodeURIComponent('Re: ' + (i.subject ?? 'your message to Roomsir'))}`}>Reply by email</a>}
              </>} />
            <Two>
              <Card title="Message"><p className="text-sm whitespace-pre-wrap">{i.message}</p></Card>
              <Col>
                <Card title="Sender"><KV items={[['Name', i.name], ['Email', i.email], ['Company', i.company], ['Phone', i.phone], ['Assigned', i.assignee], ['Consent', i.consent ? `Privacy notice ${i.consent.version ?? ''} accepted ${dateTime(i.consent.at)}` : null]]} /></Card>
                <Notes entity="cc_inquiries" id={i.id} notes={d.notes} invalidate={['detail', path]} />
              </Col>
            </Two>
            {pipe && <FormDialog open onClose={() => setPipe(false)} title="Add to hotel pipeline" fields={[{ key: 'city', label: 'City', required: true }, { key: 'country', label: 'Country code', placeholder: 'LV' }]}
              onSubmit={async (v) => { await post(`/manage/inquiries/${i.id}/to-pipeline`, v); await refresh(); }} />}
          </>
        );
      }}
    </Shell>
  );
}
