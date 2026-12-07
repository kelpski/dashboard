import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bookmark, Download, Trash2 } from 'lucide-react';
import { api, download } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useRange } from '@/lib/range';
import { dateTime } from '@/lib/format';
import { Button, Card, Empty, ErrorState, Loading, Note, PageHeader } from '@/components/ui';

export function Reports() {
  const { can } = useSession();
  const qc = useQueryClient();
  const { query, label } = useRange();
  const saved = useQuery({ queryKey: ['reports'], queryFn: () => api('/reports') });
  const res = useQuery({ queryKey: ['resources'], queryFn: () => api('/resources') });
  const groups = res.data ? [...new Set<string>(res.data.resources.map((r: any) => r.group))] : [];
  return (
    <>
      <PageHeader eyebrow="Governance" title="Reports & exports" description="Saved views and CSV exports. Exports respect your permissions (personal data stays masked without the PII permission), escape spreadsheet formulas, and are recorded in the audit log. Exports here contain the whole table; to export a filtered view, use CSV on that table's page." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Saved views" subtitle="Use “Save view” on any table to keep its filters and sort." className="lg:col-span-1">
          {saved.isLoading ? <Loading /> : saved.isError ? <ErrorState error={saved.error} /> : saved.data.reports.length === 0 ? <Empty title="No saved views yet" icon={<Bookmark className="h-5 w-5" />} /> : (
            <ul className="divide-y divide-line">{saved.data.reports.map((r: any) => (
              <li key={r.id} className="flex items-center gap-2 py-2">
                <Link to={`${r.config.path ?? '/'}${r.config.search ?? ''}`} className="flex-1 min-w-0"><p className="text-sm font-medium truncate">{r.name}</p><p className="text-[11px] text-faint">{r.report} · {dateTime(r.created_at)}</p></Link>
                <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={async () => { await api(`/reports/${r.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['reports'] }); }} />
              </li>))}</ul>
          )}
        </Card>
        <div className="lg:col-span-2 space-y-4">
          {can('finance.view') && can('reports.export') && (
            <Card title="Finance ledger" subtitle={`Paid orders, refunds, commissions and payouts · ${label} (change it with the date picker above).`}>
              <Button icon={<Download className="h-4 w-4" />} onClick={() => download(`/finance/export/ledger?${query}`)}>Download ledger CSV</Button>
            </Card>
          )}
          {!can('reports.export') ? <Note tone="warn">Your role cannot export data.</Note> : res.isLoading ? <Loading /> : res.isError ? <ErrorState error={res.error} /> : groups.map((g) => (
            <Card key={g} title={g} pad={false}>
              <ul className="divide-y divide-line">{res.data.resources.filter((r: any) => r.group === g).map((r: any) => (
                <li key={r.key} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1"><p className="text-sm font-medium">{r.label}</p><p className="text-[11px] text-faint line-clamp-1">{r.description}</p></div>
                  <Button size="sm" variant="ghost" icon={<Download className="h-3.5 w-3.5" />} onClick={() => download(`/resources/${r.key}/export`)}>CSV</Button>
                </li>))}</ul>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
