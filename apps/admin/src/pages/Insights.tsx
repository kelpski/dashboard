import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, AlertTriangle, ArrowRight, Info, TrendingUp } from 'lucide-react';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { Card, Empty, ErrorState, Loading, PageHeader, cx } from '@/components/ui';

const ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info, positive: TrendingUp } as const;
const TONE = { critical: 'text-bad', warning: 'text-warn', info: 'text-info', positive: 'text-ok' } as const;

export function InsightList({ compact }: { compact?: boolean }) {
  const q = useQuery({ queryKey: ['insights'], queryFn: () => api('/insights'), refetchInterval: 5 * 60_000 });
  const items: any[] = q.data?.insights ?? [];
  return (
    <Card title="Insights" subtitle={compact ? 'Rule-based observations. Each one shows the rule and the numbers behind it.' : undefined} action={compact && <Link to="/insights" className="text-xs text-accent hover:underline">All insights</Link>}>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorState error={q.error} /> : items.length === 0 ? <Empty title="Nothing unusual right now">Insights appear when a rule fires with enough data behind it.</Empty> : (
        <ul className={cx('grid gap-3', compact ? 'md:grid-cols-2 xl:grid-cols-3' : '')}>
          {(compact ? items.slice(0, 6) : items).map((i) => {
            const I = ICON[i.severity as keyof typeof ICON];
            return (
              <li key={i.key} className="rounded-xl border border-line p-3.5">
                <div className="flex gap-2.5">
                  <I className={cx('h-4 w-4 shrink-0 mt-0.5', TONE[i.severity as keyof typeof TONE])} aria-label={i.severity} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{i.title}</p>
                    <p className="text-[13px] text-muted mt-0.5">{i.detail}</p>
                    <details className="mt-1.5 text-[11px] text-faint"><summary className="cursor-pointer select-none">Why am I seeing this?</summary><p className="mt-1">{i.rule}</p><pre className="mt-1 whitespace-pre-wrap break-all">{JSON.stringify(i.data, null, 1)}</pre></details>
                    {i.link && <Link to={i.link} className="mt-2 inline-flex items-center gap-1 text-xs text-accent hover:underline">Investigate <ArrowRight className="h-3 w-3" /></Link>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!compact && q.data && <p className="text-[11px] text-faint mt-3">Generated {ago(q.data.generatedAt)}. Rules need minimum sample sizes before they fire, so a quiet list on a young marketplace is expected.</p>}
    </Card>
  );
}

export function Insights() {
  return (<><PageHeader title="Insights" description="Plain rules over live data — no black box. Each insight explains what triggered it and links to where you can act." /><InsightList /></>);
}
