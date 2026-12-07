import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calculator, Download, ExternalLink } from 'lucide-react';
import { api, download, post } from '@/lib/api';
import { useRange } from '@/lib/range';
import { useSession } from '@/lib/session';
import { bps, dateTime, money, num } from '@/lib/format';
import { BarList, TrendChart } from '@/components/charts';
import { DataTable } from '@/components/DataTable';
import { RangePicker } from '@/components/Layout';
import { Badge, Button, Card, ErrorState, Field, Input, Loading, Note, NotConfigured, PageHeader, Stat, Tabs } from '@/components/ui';

function Waterfall({ s }: { s: any }) {
  const rows: [string, number, 'in' | 'out' | 'total' | 'info'][] = [
    ['Customer payments (incl. deposits)', s.customer_payments, 'info'],
    ['− Refundable deposits collected', s.deposits_collected, 'info'],
    ['Gross booking value', s.gbv, 'total'],
    ['− Paid to vendors (earnings)', s.vendor_earnings, 'out'],
    ['Roomsir commission', s.commission, 'total'],
    ['− Commission reversed by refunds', s.commission_reversed, 'out'],
    ['− Stripe processing fees', s.processing_fees, 'out'],
    ['Net platform revenue', s.net_platform_revenue, 'total'],
    ['− Operating expenses', s.expenses, 'out'],
    ['Operating profit', s.operating_profit, 'total'],
  ];
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map(([l, v, k]) => (
          <tr key={l} className={k === 'total' ? 'border-t border-line font-semibold' : ''}>
            <td className={`py-1.5 ${k === 'out' || l.startsWith('−') ? 'pl-4 text-muted' : ''}`}>{l}</td>
            <td className={`py-1.5 text-right num ${k === 'total' && v < 0 ? 'text-bad' : ''}`}>{money(v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FinanceOverview() {
  const r = useRange();
  const { can } = useSession();
  const q = useQuery({ queryKey: ['finance', r.query], queryFn: () => api(`/finance/overview?${r.query}`) });
  const [tab, setTab] = useState<'revenue' | 'gbv' | 'expenses'>('revenue');
  return (
    <>
      <PageHeader eyebrow="Finance" title="Finance overview" description="Management view of money flowing through Roomsir, from the order database. Not an accounting statement."
        actions={<>{can('reports.export') && <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => download(`/finance/export/ledger?${r.query}`)}>Ledger CSV</Button>}<RangePicker /></>} />
      {q.isLoading ? <Loading rows={8} /> : q.isError ? <ErrorState error={q.error} /> : (() => {
        const s = q.data.summary;
        return (
          <div className="space-y-4">
            <Card><div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-5">
              <Stat label="Gross booking value" value={money(s.gbv)} /><Stat label="Commission" value={money(s.commission)} /><Stat label="Net platform revenue" value={money(s.net_platform_revenue)} /><Stat label="Operating profit" value={money(s.operating_profit)} tone={s.operating_profit < 0 ? 'bad' : undefined} />
              <Stat label="Refunds" value={money(s.refunds)} /><Stat label="Deposits held" value={money(s.deposits_held)} hint="Liability" /><Stat label="Payouts outstanding" value={money(s.payouts_outstanding)} /><Stat label="Failed payouts" value={money(s.payouts_failed)} tone={s.payouts_failed ? 'bad' : undefined} />
            </div></Card>
            <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
              <Card title="Trend" action={<Tabs value={tab} onChange={setTab} items={[{ value: 'revenue', label: 'Commission' }, { value: 'gbv', label: 'GBV' }, { value: 'expenses', label: 'Expenses' }]} />}>
                <TrendChart data={q.data.trends[tab]} fmt="money" height={260} label={`${tab} trend`} />
              </Card>
              <Card title="From customer payment to profit"><Waterfall s={s} /></Card>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Order composition"><DataTable rows={[{ item: 'Rental (gross)', amount: s.rental_gross }, { item: 'Discounts', amount: s.discounts }, { item: 'of which promo codes', amount: s.promo_discounts }, { item: 'Delivery fees', amount: s.delivery_fees }, { item: 'Tax', amount: s.taxes }]} /></Card>
              <Card title="Expenses by category"><BarList rows={q.data.expensesByCategory} label="category" value="amount" fmt="money" empty="No expenses recorded." /></Card>
              <Card title="Money in motion"><DataTable rows={[{ item: 'Payouts paid', amount: s.payouts_paid }, { item: 'Payouts outstanding', amount: s.payouts_outstanding }, { item: 'Refunds pending', amount: s.refunds_pending }, { item: 'Deposit refunds', amount: s.deposit_refunds }, { item: 'Billing disputes', amount: null, count: s.billing_disputes }]} /></Card>
            </div>
            {q.data.notes.map((n: string) => <Note key={n} tone={/overstated|simulator/.test(n) ? 'warn' : 'info'}>{n}</Note>)}
            <CommissionCalculator />
          </div>
        );
      })()}
    </>
  );
}

function CommissionCalculator() {
  const [v, setV] = useState({ rentalNet: '100', deliveryFee: '10', promoShare: '0', rate: '15' });
  const [res, setRes] = useState<any>(null);
  const c = (x: string) => Math.round(Number(x.replace(',', '.')) * 100) || 0;
  const run = async () => setRes(await post('/finance/commission/calculate', { rentalNet: c(v.rentalNet), deliveryFee: c(v.deliveryFee), promoShare: c(v.promoShare), rateBps: c(v.rate) }));
  return (
    <Card title="Commission calculator" subtitle="Uses the same rules as the marketplace checkout.">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end">
        {([['rentalNet', 'Rental after discounts (€)'], ['deliveryFee', 'Delivery fee (€)'], ['promoShare', 'Vendor-funded promo (€)'], ['rate', 'Commission (%)']] as const).map(([k, l]) => (
          <Field key={k} label={l}>{(id) => <Input id={id} inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}</Field>
        ))}
        <Button icon={<Calculator className="h-4 w-4" />} onClick={run}>Calculate</Button>
      </div>
      {res && <div className="mt-4 grid grid-cols-3 gap-4"><Stat label="Commission base" value={money(res.base)} /><Stat label="Roomsir commission" value={money(res.commission)} /><Stat label="Vendor earnings" value={money(res.vendorEarnings)} /><p className="col-span-3 text-xs text-faint">{res.note}</p></div>}
    </Card>
  );
}

export function Stripe() {
  const q = useQuery({ queryKey: ['stripe'], queryFn: () => api('/finance/stripe') });
  const rates = useQuery({ queryKey: ['commission-rates'], queryFn: () => api('/finance/commission/rates') });
  return (
    <>
      <PageHeader eyebrow="Finance" title="Stripe" description="Read-only view of the Stripe platform account. Money is never moved from here." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : q.data.status.status !== 'configured' ? <NotConfigured name="Stripe" requirements="STRIPE_READ_KEY (a restricted key with read access)">Order and payout data is still shown from the marketplace database.</NotConfigured> : (
        <div className="space-y-4">
          <div className="flex items-center gap-2"><Badge tone={q.data.status.mode === 'live' ? 'bad' : 'neutral'}>{q.data.status.mode} mode</Badge>{q.data.status.dashboard && <a className="text-xs text-accent inline-flex items-center gap-1" href={q.data.status.dashboard} target="_blank" rel="noreferrer noopener">Open Stripe dashboard <ExternalLink className="h-3 w-3" /></a>}</div>
          {q.data.balance?.error ? <ErrorState error={{ message: q.data.balance.error }} /> : (
            <Card title="Balance"><div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {(q.data.balance?.available ?? []).map((b: any) => <Stat key={`a${b.currency}`} label={`Available (${b.currency.toUpperCase()})`} value={money(b.amount)} />)}
              {(q.data.balance?.pending ?? []).map((b: any) => <Stat key={`p${b.currency}`} label={`Pending (${b.currency.toUpperCase()})`} value={money(b.amount)} />)}
            </div></Card>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Platform payouts"><DataTable rows={q.data.payouts?.data} columns={['created', 'amount', 'currency', 'status', 'arrival_date']} render={{ created: (r) => unix(r.created), arrival_date: (r) => unix(r.arrival_date) }} empty={q.data.payouts?.error ?? 'None.'} /></Card>
            <Card title="Disputes / chargebacks"><DataTable rows={q.data.disputes?.data} columns={['created', 'amount', 'reason', 'status']} render={{ created: (r) => unix(r.created) }} empty={q.data.disputes?.error ?? 'None.'} /></Card>
            <Card title="Connected accounts"><DataTable rows={(q.data.accounts?.data ?? []).map((a: any) => ({ account: a.id, name: a.business_profile?.name ?? a.settings?.dashboard?.display_name, charges: a.charges_enabled, payouts: a.payouts_enabled, details_submitted: a.details_submitted, requirements_due: (a.requirements?.currently_due ?? []).length }))} empty={q.data.accounts?.error ?? 'None.'} /></Card>
            <Card title="Recent events"><DataTable rows={(q.data.events?.data ?? []).map((e: any) => ({ created: e.created, type: e.type, livemode: e.livemode }))} render={{ created: (r) => unix(r.created) }} empty={q.data.events?.error ?? 'None.'} /></Card>
          </div>
        </div>
      )}
      <div className="mt-4">
        <Card title="Commission rates by vendor" subtitle={rates.data?.note}>{rates.isLoading ? <Loading /> : <DataTable rows={rates.data?.vendors} render={{ commission_bps: (r) => <span className="num">{bps(r.commission_bps)}</span> }} />}</Card>
      </div>
    </>
  );
}
const unix = (t: number | null | undefined) => <span className="num whitespace-nowrap">{t ? dateTime(t * 1000) : '—'}</span>;
export const _n = num;
