import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Pause, Play } from 'lucide-react';
import { api } from '@/lib/api';
import { ago, dateTime, humanize } from '@/lib/format';
import { Badge, Button, Card, ErrorState, Loading, Note, PageHeader, Select, cx } from '@/components/ui';

const TYPES = ['order_paid', 'payment_failed', 'order_status', 'customer_registered', 'vendor_application', 'product_published', 'refund', 'support_request', 'dispute', 'inquiry', 'behaviour'];
const TONE: Record<string, string> = { order_paid: 'ok', payment_failed: 'bad', refund: 'warn', dispute: 'bad', vendor_application: 'info', inquiry: 'info', behaviour: 'neutral' };
const href = (e: any) => (e.source === 'orders' || e.source === 'order_events' || e.source === 'refunds' || e.source === 'disputes' ? `/orders/${e.ref}` : e.source === 'users' ? `/customers/${e.ref}` : e.source === 'vendor_profiles' ? `/vendors/${e.ref}` : e.source === 'products' ? `/products/${e.ref}` : e.source === 'support_tickets' ? `/operations/support/${e.ref}` : e.source === 'cc_inquiries' ? `/inbox/${e.ref}` : null);

export function Activity() {
  const [type, setType] = useState('');
  const [platform, setPlatform] = useState('');
  const [live, setLive] = useState(true);
  const q = useQuery({ queryKey: ['activity', type], queryFn: () => api(`/analytics/activity${type ? `?types=${type}` : ''}`), refetchInterval: live ? 15_000 : false });
  const rows = (q.data?.events ?? []).filter((e: any) => !platform || e.platform === platform);
  return (
    <>
      <PageHeader title="Live activity" description="A merged feed of transactions and behaviour across roomsir.com and the marketplace."
        actions={<Button size="sm" icon={live ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} onClick={() => setLive(!live)}>{live ? 'Pause' : 'Resume'}</Button>} />
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
          <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type"><option value="">All event types</option>{TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select>
          <Select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform"><option value="">All platforms</option><option value="marketing">roomsir.com</option><option value="marketplace">Marketplace</option><option value="ios">iOS</option><option value="android">Android</option></Select>
          <span className="ml-auto flex items-center gap-2 text-xs text-faint"><span className={cx('h-2 w-2 rounded-full', live ? 'bg-ok animate-pulse' : 'bg-faint')} />{live ? 'Live · every 15 s' : 'Paused'}</span>
        </div>
        {q.isLoading ? <div className="p-4"><Loading rows={8} /></div> : q.isError ? <div className="p-4"><ErrorState error={q.error} /></div> : rows.length === 0 ? <p className="p-8 text-center text-sm text-faint">No activity yet.</p> : (
          <ol className="divide-y divide-line/60">
            {rows.map((e: any, i: number) => {
              const h = href(e);
              const body = (
                <div className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                  <span className="w-20 shrink-0 text-[11px] text-faint num" title={dateTime(e.at)}>{ago(e.at).replace(' ago', '')}</span>
                  <Badge tone={TONE[e.type] ?? 'info'}>{humanize(e.type)}</Badge>
                  <span className="truncate flex-1">{e.title}</span>
                  <span className="text-[11px] text-faint">{e.platform === 'marketing' ? 'roomsir.com' : humanize(e.platform)}</span>
                </div>
              );
              return <li key={i} className={cx(h && 'hover:bg-raised/50')}>{h ? <Link to={h}>{body}</Link> : body}</li>;
            })}
          </ol>
        )}
      </Card>
      {q.data && <div className="mt-3"><Note>{q.data.freshness}</Note></div>}
    </>
  );
}
