import { useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { format } from 'date-fns';
import { cx } from './ui';
import { formatValue, num } from '@/lib/format';

export const SERIES = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];
type Pt = { t: string | Date; v: number };

const tickFor = (bucket?: string) => (t: string) => {
  const d = new Date(t);
  return bucket === 'hour' ? format(d, 'HH:mm') : bucket === 'month' ? format(d, 'MMM yy') : format(d, 'd MMM');
};

function Tip({ active, payload, fmt, bucket }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 shadow-pop text-xs">
      <p className="text-faint mb-1">{format(new Date(p.t), bucket === 'hour' ? 'd MMM, HH:mm' : bucket === 'month' ? 'MMMM yyyy' : 'EEE d MMM yyyy')}</p>
      <p className="num font-semibold text-ink"><span className="inline-block h-2 w-2 rounded-full mr-1.5" style={{ background: 'var(--c1)' }} />{formatValue(p.v, fmt)}</p>
      {p.prev != null && <p className="num text-muted mt-0.5"><span className="inline-block h-0.5 w-2 mr-1.5 align-middle" style={{ background: 'var(--c-prev)' }} />Previous: {formatValue(p.prev, fmt)}</p>}
    </div>
  );
}

/** Single-measure trend with an optional previous-period overlay (same axis, same unit). */
export function TrendChart({ data, previous, fmt = 'number', bucket, height = 220, label }: { data: Pt[]; previous?: Pt[] | null; fmt?: string; bucket?: string; height?: number; label?: string }) {
  if (!data?.length) return <p className="text-xs text-faint py-8 text-center">No data in this period.</p>;
  const rows = data.map((d, i) => ({ t: d.t, v: Number(d.v), prev: previous?.[i] ? Number(previous[i].v) : null }));
  const money = fmt === 'money';
  // An all-zero series has no shape to show; an axis of invented ticks would only mislead.
  if (rows.every((r) => !r.v && !r.prev)) return <div style={{ height }} className="grid place-items-center text-sm text-faint">No activity in this period (every value is zero).</div>;
  return (
    <div role="img" aria-label={label ?? 'Trend chart'} style={{ height }}>
      <ResponsiveContainer>
        <AreaChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="fill1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--c1)" stopOpacity={0.18} /><stop offset="100%" stopColor="var(--c1)" stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="rgb(var(--line))" strokeDasharray="2 4" />
          <XAxis dataKey="t" tickFormatter={tickFor(bucket)} tickLine={false} axisLine={false} minTickGap={28} />
          <YAxis width={money ? 64 : 40} tickLine={false} axisLine={false} tickFormatter={(v) => (money ? `€${num(v / 100, true)}` : num(v, true))} allowDecimals={false} />
          <Tooltip content={<Tip fmt={fmt} bucket={bucket} />} />
          {previous && <Line dataKey="prev" stroke="var(--c-prev)" strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />}
          <Area dataKey="v" stroke="var(--c1)" strokeWidth={2} fill="url(#fill1)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'rgb(var(--surface))' }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Sparkline({ data, height = 36 }: { data: Pt[]; height?: number }) {
  if (!data?.length) return null;
  return (
    <div style={{ height }} aria-hidden>
      <ResponsiveContainer>
        <AreaChart data={data.map((d) => ({ v: Number(d.v) }))} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
          <Area dataKey="v" stroke="var(--c1)" strokeWidth={1.5} fill="var(--c1)" fillOpacity={0.08} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars in HTML: readable labels, value at the end, hover detail. */
export function BarList({ rows, label, value, fmt = 'number', max = 12, secondary, empty = 'No data in this period.' }: {
  rows: any[] | null | undefined; label: string | ((r: any) => ReactNode); value: string; fmt?: string; max?: number; secondary?: (r: any) => ReactNode; empty?: string;
}) {
  const [all, setAll] = useState(false);
  if (!rows?.length) return <p className="text-xs text-faint py-6 text-center">{empty}</p>;
  const shown = all ? rows : rows.slice(0, max);
  const top = Math.max(...rows.map((r) => Number(r[value]) || 0), 1);
  return (
    <div>
      <ul className="space-y-1.5">
        {shown.map((r, i) => {
          const v = Number(r[value]) || 0;
          return (
            <li key={i} className="group relative" title={`${typeof label === 'string' ? r[label] : ''} ${formatValue(v, fmt)}`}>
              <div className="absolute inset-y-0 left-0 rounded-[4px] bg-[var(--c1)] opacity-[0.14] group-hover:opacity-25 transition-opacity" style={{ width: `${Math.max(1.5, (v / top) * 100)}%` }} />
              <div className="relative flex items-center justify-between gap-3 px-2 py-1 text-[13px]">
                <span className="truncate">{typeof label === 'string' ? r[label] ?? '(not set)' : label(r)}</span>
                <span className="num shrink-0 text-muted">{secondary && <span className="text-faint mr-2">{secondary(r)}</span>}{formatValue(v, fmt)}</span>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > max && <button className="mt-2 text-xs text-accent hover:underline" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>}
    </div>
  );
}

/** Vertical bars for categorical counts over an ordered axis (e.g. scroll depth, weekdays). */
export function Columns({ rows, x, y, fmt = 'number', height = 180, xFormat }: { rows: any[]; x: string; y: string; fmt?: string; height?: number; xFormat?: (v: any) => string }) {
  if (!rows?.length) return <p className="text-xs text-faint py-6 text-center">No data in this period.</p>;
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={rows.map((r) => ({ ...r, [y]: Number(r[y]) }))} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="rgb(var(--line))" strokeDasharray="2 4" />
          <XAxis dataKey={x} tickLine={false} axisLine={false} tickFormatter={xFormat} />
          <YAxis width={40} tickLine={false} axisLine={false} tickFormatter={(v) => num(v, true)} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'rgb(var(--raised))' }} content={({ active, payload }: any) => active && payload?.length ? (
            <div className="rounded-lg border border-line bg-surface px-3 py-2 shadow-pop text-xs"><p className="text-faint">{xFormat ? xFormat(payload[0].payload[x]) : payload[0].payload[x]}</p><p className="num font-semibold">{formatValue(payload[0].value, fmt)}</p></div>) : null} />
          <Bar dataKey={y} fill="var(--c1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Funnel as aligned bars with step conversion. */
export function Funnel({ stages }: { stages: { key: string; label: string; value: number | null; stepRate: number | null; population?: string }[] }) {
  const top = Math.max(...stages.map((s) => s.value ?? 0), 1);
  return (
    <ol className="space-y-1">
      {stages.map((s, i) => (
        <li key={s.key} className="grid grid-cols-[minmax(140px,220px)_1fr_90px] items-center gap-3 text-[13px]">
          <span className="truncate"><span className="text-faint num mr-1.5">{i + 1}.</span>{s.label}</span>
          <div className="relative h-6 rounded-[4px] bg-raised overflow-hidden" title={s.population}>
            {s.value != null && <div className={cx('absolute inset-y-0 left-0 rounded-[4px]', s.population?.startsWith('customers') ? 'bg-[var(--c3)]' : 'bg-[var(--c1)]')} style={{ width: `${Math.max(0.8, (s.value / top) * 100)}%`, opacity: 0.8 }} />}
            <span className="absolute inset-y-0 left-2 flex items-center num text-xs font-semibold text-ink mix-blend-normal">{s.value == null ? 'n/a' : num(s.value)}</span>
          </div>
          <span className="num text-right text-xs text-muted">{s.stepRate == null ? '' : `${s.stepRate.toFixed(1)}% step`}</span>
        </li>
      ))}
    </ol>
  );
}

/** Cohort heatmap: one sequential hue, light → dark by retention share. */
export function CohortGrid({ cohorts }: { cohorts: { cohort: string; m: number; customers: number }[] }) {
  if (!cohorts?.length) return <p className="text-xs text-faint py-6 text-center">No paying customers yet.</p>;
  const byCohort = new Map<string, Map<number, number>>();
  for (const c of cohorts) {
    if (!byCohort.has(c.cohort)) byCohort.set(c.cohort, new Map());
    byCohort.get(c.cohort)!.set(c.m, c.customers);
  }
  const maxM = Math.min(12, Math.max(...cohorts.map((c) => c.m)));
  return (
    <div className="overflow-x-auto">
      <table className="text-xs num">
        <thead><tr><th className="text-left font-medium text-faint pr-3 pb-1">Cohort</th><th className="text-right font-medium text-faint pr-3">Size</th>{Array.from({ length: maxM + 1 }, (_, m) => <th key={m} className="font-medium text-faint w-12 text-center">M{m}</th>)}</tr></thead>
        <tbody>
          {[...byCohort.entries()].map(([cohort, ms]) => {
            const size = ms.get(0) ?? 0;
            return (
              <tr key={cohort}>
                <td className="pr-3 py-0.5 whitespace-nowrap">{format(new Date(cohort), 'MMM yyyy')}</td>
                <td className="pr-3 text-right">{size}</td>
                {Array.from({ length: maxM + 1 }, (_, m) => {
                  const v = ms.get(m);
                  const share = v && size ? v / size : 0;
                  return (
                    <td key={m} className="p-0.5">
                      <div className="h-7 w-12 rounded-[4px] flex items-center justify-center" style={{ background: v ? `color-mix(in oklab, var(--c1) ${Math.round(12 + share * 78)}%, transparent)` : 'rgb(var(--raised))', color: share > 0.5 ? 'white' : 'rgb(var(--ink))' }} title={v ? `${v} of ${size} customers ordered in month ${m}` : ''}>
                        {v ? `${Math.round(share * 100)}%` : ''}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
