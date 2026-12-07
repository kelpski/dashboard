import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronRight, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { METRICS, METRIC_MAP, PRESETS } from '@roomsir-cc/shared';
import { api } from '@/lib/api';
import { useRange } from '@/lib/range';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import { ago, dateTime } from '@/lib/format';
import { KpiCard } from '@/components/Kpi';
import { TrendChart } from '@/components/charts';
import { attentionItems, RangePicker } from '@/components/Layout';
import { Badge, Button, Card, Dialog, ErrorState, Loading, PageHeader, Skeleton, cx } from '@/components/ui';
import { InsightList } from './Insights';

const SERIES_METRICS = ['gbv', 'bookings', 'platform_revenue', 'customers_new', 'refunds', 'completed_rentals', 'cancelled_rentals', 'website_visitors', 'expenses'];

export function Dashboard() {
  const range = useRange();
  const { session } = useSession();
  const { prefs, loaded, save } = usePrefs();
  const role = session?.admin?.role;
  const defaultPreset = role === 'finance_manager' ? 'finance' : role === 'operations_manager' ? 'operations' : role === 'marketing_manager' ? 'marketing' : role === 'customer_support' ? 'support' : 'founder';
  const chosen: string[] = prefs?.dashboard?.metrics ?? PRESETS[defaultPreset].metrics;
  const [selected, setSelected] = useState<string>('gbv');
  const [customize, setCustomize] = useState(false);
  const series = chosen.filter((k) => SERIES_METRICS.includes(k));
  const kpis = useQuery({ queryKey: ['kpis', range.query, series.join(',')], queryFn: () => api(`/dashboard/kpis?${range.query}&series=${series.join(',')}`), refetchInterval: 60_000 });
  const trend = useQuery({ queryKey: ['series', selected, range.query], queryFn: () => api(`/dashboard/series/${selected}?${range.query}`), enabled: SERIES_METRICS.includes(selected) });
  const att = useQuery({ queryKey: ['attention'], queryFn: () => api('/dashboard/attention'), refetchInterval: 60_000 });
  const byKey = useMemo(() => new Map<string, any>((kpis.data?.metrics ?? []).map((m: any) => [m.key, m])), [kpis.data]);
  const sel = METRIC_MAP[selected] ?? METRIC_MAP.gbv;
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHeader eyebrow={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} title={`${greeting}, ${session?.admin?.fullName.split(' ')[0] ?? ''}`}
        description="Live figures from the shared Roomsir database. Every number explains how it is calculated — select the ⓘ icon."
        actions={<>
          <span className="text-xs text-faint hidden md:inline">{kpis.data ? `Updated ${ago(kpis.data.generatedAt)}` : ''}</span>
          <Button size="sm" variant="ghost" icon={<RefreshCw className={cx('h-4 w-4', kpis.isFetching && 'animate-spin')} />} onClick={() => kpis.refetch()} aria-label="Refresh" />
          <Button size="sm" icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setCustomize(true)}>Customize</Button>
          <RangePicker />
        </>} />

      {kpis.isError ? <ErrorState error={kpis.error} /> : (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
          {(!loaded || kpis.isLoading ? chosen.map((k) => <Skeleton key={k} className="h-[124px] rounded-2xl" />) : chosen.map((k) => {
            const def = METRIC_MAP[k];
            const m = byKey.get(k);
            if (!def || !m) return null;
            return <KpiCard key={k} def={def} value={m.value} previous={m.previous} change={m.change} series={m.series} rangeLabel={range.label} active={selected === k} onSelect={() => SERIES_METRICS.includes(k) && setSelected(k)} />;
          }))}
        </div>
      )}

      <div className="grid gap-4 mt-4 xl:grid-cols-[1fr_380px]">
        <Card title={sel.label} subtitle={<>Current period (solid) vs previous period (dashed) · {range.label}. Select a KPI with a trend to chart it.</>}
          action={<select aria-label="Chart metric" className="h-8 rounded-lg border border-line bg-surface px-2 text-xs" value={selected} onChange={(e) => setSelected(e.target.value)}>{SERIES_METRICS.map((k) => <option key={k} value={k}>{METRIC_MAP[k].label}</option>)}</select>}>
          {trend.isLoading ? <Skeleton className="h-[260px]" /> : trend.data ? <TrendChart data={trend.data.series} previous={trend.data.previous} bucket={trend.data.bucket} fmt={sel.format === 'money' ? 'money' : 'number'} height={260} label={`${sel.label} trend`} /> : null}
        </Card>
        <Card title="Needs attention" subtitle="Open items across the platform, right now." action={att.data && <Badge tone={attentionItems(att.data.attention).length ? 'warn' : 'ok'}>{attentionItems(att.data.attention).length ? `${attentionItems(att.data.attention).reduce((s, i) => s + i.n, 0)} open` : 'All clear'}</Badge>}>
          {att.isLoading ? <Loading /> : (
            <ul className="-mx-2">
              {attentionItems(att.data?.attention).length === 0 && <li className="text-sm text-muted px-2 py-6 text-center">Nothing needs attention.</li>}
              {attentionItems(att.data?.attention).map((i) => (
                <li key={i.key}><Link to={i.href} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-[13px] hover:bg-raised"><span>{i.label}</span><span className="flex items-center gap-1"><span className="num font-semibold">{i.n}</span><ChevronRight className="h-3.5 w-3.5 text-faint" /></span></Link></li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4"><InsightList compact /></div>
      {kpis.data && <p className="text-[11px] text-faint mt-4">Period: {dateTime(kpis.data.range.from)} – {dateTime(kpis.data.range.to)} (UTC, end exclusive){kpis.data.range.prevFrom ? ` · compared with ${dateTime(kpis.data.range.prevFrom)} – ${dateTime(kpis.data.range.prevTo)}` : ''}.</p>}

      {customize && <Customize open onClose={() => setCustomize(false)} value={chosen} onSave={(metrics) => save({ dashboard: { ...(prefs?.dashboard ?? {}), metrics } })} />}
    </>
  );
}

function Customize({ open, onClose, value, onSave }: { open: boolean; onClose: () => void; value: string[]; onSave: (m: string[]) => void }) {
  const [list, setList] = useState<string[]>(value);
  const move = (i: number, d: number) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; setList(n); };
  return (
    <Dialog open={open} onClose={onClose} title="Customize dashboard" wide
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => { onSave(list); onClose(); }}>Save layout</Button></>}>
      <div>
        <p className="text-xs font-medium text-muted mb-2">Start from a preset</p>
        <div className="flex flex-wrap gap-2">{Object.entries(PRESETS).map(([k, p]) => <Button key={k} size="sm" onClick={() => setList(p.metrics)}>{p.label}</Button>)}</div>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-medium text-muted mb-2">Shown, in order</p>
          <ol className="space-y-1">
            {list.map((k, i) => (
              <li key={k} className="flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[13px]">
                <span className="flex-1 truncate">{METRIC_MAP[k]?.label ?? k}</span>
                <button className="p-1 text-faint hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button className="p-1 text-faint hover:text-ink disabled:opacity-30" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
                <button className="p-1 text-faint hover:text-bad" onClick={() => setList(list.filter((x) => x !== k))} aria-label="Remove">×</button>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <p className="text-xs font-medium text-muted mb-2">Available</p>
          <ul className="space-y-1 max-h-80 overflow-y-auto">
            {METRICS.filter((m) => !list.includes(m.key)).map((m) => (
              <li key={m.key}><button onClick={() => setList([...list, m.key])} className="w-full text-left rounded-lg px-2 py-1 text-[13px] hover:bg-raised">+ {m.label}</button></li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
