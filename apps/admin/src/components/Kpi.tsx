import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Info, Minus } from 'lucide-react';
import type { MetricDef } from '@roomsir-cc/shared';
import { formatValue } from '@/lib/format';
import { Sparkline } from './charts';
import { cx } from './ui';

const FMT: Record<string, string> = { money: 'money', count: 'number', percent: 'percent', days: 'duration' };
const SOURCE: Record<string, string> = { transactions: 'Orders & payments (database)', analytics: 'Consented analytics events', accounts: 'Accounts (database)', operations: 'Rentals & deliveries (database)', expenses: 'Expenses & campaign spend' };

export function KpiCard({ def, value, previous, change, series, active, onSelect, rangeLabel }: {
  def: MetricDef; value: number | null; previous: number | null; change: number | null; series?: { t: string; v: number }[] | null; active?: boolean; onSelect?: () => void; rangeLabel: string;
}) {
  const [info, setInfo] = useState(false);
  const fmt = FMT[def.format];
  const good = change == null || change === 0 ? null : def.invert ? change < 0 : change > 0;
  return (
    <div className={cx('group relative rounded-2xl border bg-surface p-4 shadow-card transition-colors animate-in', active ? 'border-accent ring-1 ring-accent/30' : 'border-line hover:border-accent/40')}>
      <div className="flex items-start justify-between gap-2">
        <button onClick={onSelect} className="text-left text-[12px] font-medium text-muted leading-snug hover:text-ink">{def.label}</button>
        <button onClick={() => setInfo(!info)} onBlur={() => setInfo(false)} className="text-faint hover:text-ink -m-1 p-1" aria-label={`How ${def.label} is calculated`} aria-expanded={info}><Info className="h-3.5 w-3.5" /></button>
      </div>
      <button onClick={onSelect} className="block text-left w-full">
        <p className="num text-[26px] font-semibold tracking-tight mt-1.5 leading-none">{value == null ? <span className="text-faint text-lg font-medium">No data</span> : formatValue(value, fmt)}</p>
        <div className="flex items-center gap-1.5 mt-2 text-[11px] min-h-4">
          {def.snapshot ? <span className="text-faint">Right now</span> : change == null ? <span className="text-faint">{previous == null ? 'No comparison' : 'Previous: ' + formatValue(previous, fmt)}</span> : (
            <>
              <span className={cx('inline-flex items-center gap-0.5 font-semibold num', good ? 'text-ok' : good === false ? 'text-bad' : 'text-muted')}>
                {change > 0 ? <ArrowUpRight className="h-3 w-3" /> : change < 0 ? <ArrowDownRight className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                {Math.abs(change).toFixed(1)}%
              </span>
              <span className="text-faint">vs {formatValue(previous, fmt)}</span>
            </>
          )}
        </div>
        {series && <div className="mt-2 -mx-1"><Sparkline data={series} /></div>}
      </button>
      {info && (
        <div className="absolute z-20 left-3 right-3 top-9 rounded-xl border border-line bg-surface p-3 shadow-pop text-xs space-y-1.5" role="tooltip">
          <p className="text-ink">{def.definition}</p>
          <p className="text-faint">Source: {SOURCE[def.source]} · Period: {def.snapshot ? 'current state' : rangeLabel}</p>
          <Link to={def.link} className="text-accent hover:underline">Open the detailed report →</Link>
        </div>
      )}
    </div>
  );
}
