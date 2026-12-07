import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Bookmark, ChevronLeft, ChevronRight, Columns3, Download, EyeOff, Search, X } from 'lucide-react';
import { api, download, post, qs } from '@/lib/api';
import { useSession } from '@/lib/session';
import { humanize, num } from '@/lib/format';
import { Cell } from './Cell';
import { Badge, Button, Card, ErrorState, Input, Loading, Select, cx } from './ui';
import { RecordDrawer } from './RecordDrawer';

export interface ColumnMeta { key: string; label: string; type: string; sortable: boolean; hidden: boolean; filter: readonly string[] | 'bool' | null; pii: boolean }
export interface ResourceMeta { key: string; label: string; group: string; description: string; link: string | null; defaultSort: string; defaultDir: 'asc' | 'desc'; hasDate: boolean; rawTable: string | null; columns: ColumnMeta[] }

/**
 * Server-paged, server-sorted table over a declared resource. All state lives in
 * the URL (search, filters, sort, page), so any view can be bookmarked or shared.
 */
export function ResourceTable({ resource, fixed = {}, selectable, toolbar, rowActions, compact, title, onLoaded }: {
  resource: string; fixed?: Record<string, string>; selectable?: (selected: string[], clear: () => void) => ReactNode; toolbar?: ReactNode;
  rowActions?: (row: any) => ReactNode; compact?: boolean; title?: ReactNode; onLoaded?: (meta: ResourceMeta) => void;
}) {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useSession();
  const prefix = compact ? `${resource}.` : '';
  const get = (k: string) => sp.get(prefix + k) ?? undefined;
  const set = (patch: Record<string, string | undefined>, resetPage = true) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(prefix + k, v) : n.delete(prefix + k));
    if (resetPage) n.delete(prefix + 'page');
    setSp(n, { replace: true });
  };
  const [search, setSearch] = useState(get('search') ?? '');
  useEffect(() => { const t = setTimeout(() => (search !== (get('search') ?? '') ? set({ search }) : null), 300); return () => clearTimeout(t); }, [search]); // eslint-disable-line
  const params: Record<string, string | undefined> = { pageSize: compact ? '10' : get('pageSize') ?? '50', page: get('page'), sort: get('sort'), dir: get('dir'), search: get('search'), from: get('from'), to: get('to') };
  for (const [k, v] of sp.entries()) if (k.startsWith(prefix + 'f.')) params[k.slice(prefix.length)] = v;
  Object.assign(params, fixed);
  const q = useQuery({ queryKey: ['resource', resource, params], queryFn: () => api(`/resources/${resource}${qs(params)}`), placeholderData: keepPreviousData });
  const meta: ResourceMeta | undefined = q.data?.resource;
  useEffect(() => { if (meta && onLoaded) onLoaded(meta); }, [meta?.key]); // eslint-disable-line
  const hiddenKey = `cc.cols.${resource}`;
  const [hidden, setHidden] = useState<string[] | null>(() => JSON.parse(localStorage.getItem(hiddenKey) ?? 'null'));
  const visible = useMemo(() => meta?.columns.filter((c) => (hidden ? !hidden.includes(c.key) : !c.hidden) && c.type !== 'id') ?? [], [meta, hidden]);
  const [selected, setSelected] = useState<string[]>([]);
  const [record, setRecord] = useState<string | null>(null);
  const [colsOpen, setColsOpen] = useState(false);
  const page = Number(get('page') ?? 1);
  const pageSize = Number(params.pageSize);
  const total = q.data?.total ?? 0;
  const sortKey = get('sort') ?? meta?.defaultSort;
  const dir = get('dir') ?? meta?.defaultDir ?? 'desc';
  const filters = meta?.columns.filter((c) => c.filter && !(`f.${c.key}` in fixed)) ?? [];
  const activeFilters = Object.keys(params).filter((k) => k.startsWith('f.') && !(k in fixed) && params[k]);

  const open = (row: any) => {
    if (!meta) return;
    if (meta.link) {
      const href = meta.link.replace(/:(\w+)/g, (_, k) => encodeURIComponent(row[k] ?? ''));
      if (!href.includes('//') && !href.endsWith('/')) return nav(href);
    }
    if (meta.rawTable && row.id) setRecord(String(row.id));
  };
  const toggleCol = (k: string) => {
    const cur = hidden ?? meta!.columns.filter((c) => c.hidden).map((c) => c.key);
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    setHidden(next);
    localStorage.setItem(hiddenKey, JSON.stringify(next));
  };
  const saveView = async () => {
    const name = window.prompt('Name this view (saved to Reports & exports)');
    if (!name || name.trim().length < 2) return;
    await post('/reports', { name: name.trim(), report: resource, config: { path: window.location.pathname, search: window.location.search } });
  };
  const exportCsv = () => download(`/resources/${resource}/export${qs({ ...params, page: undefined, pageSize: undefined })}`);

  return (
    <Card pad={false} title={title} className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-faint" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${meta?.label.toLowerCase() ?? ''}…`} className="pl-8" aria-label="Search" />
        </div>
        {filters.map((f) => (
          <Select key={f.key} aria-label={`Filter by ${f.label}`} value={params[`f.${f.key}`] ?? ''} onChange={(e) => set({ [`f.${f.key}`]: e.target.value || undefined })} className={cx(params[`f.${f.key}`] && 'border-accent text-accent')}>
            <option value="">{f.label}: all</option>
            {f.filter === 'bool' ? (<><option value="true">{f.label}: yes</option><option value="false">{f.label}: no</option></>) : f.filter!.map((v) => <option key={v} value={v}>{humanize(v)}</option>)}
          </Select>
        ))}
        {meta?.hasDate && !compact && (
          <div className="flex items-center gap-1 text-xs text-muted">
            <Input type="date" value={get('from') ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} className="w-[140px] h-8" aria-label="From date" />
            <span>–</span>
            <Input type="date" value={get('to') ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} className="w-[140px] h-8" aria-label="To date" />
          </div>
        )}
        {(activeFilters.length > 0 || get('search') || get('from') || get('to')) && (
          <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => { setSearch(''); set(Object.fromEntries([...activeFilters, 'search', 'from', 'to'].map((k) => [k, undefined]))); }}>Clear</Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          {!compact && (
            <div className="relative">
              <Button size="sm" variant="ghost" icon={<Columns3 className="h-4 w-4" />} onClick={() => setColsOpen(!colsOpen)} aria-expanded={colsOpen}>Columns</Button>
              {colsOpen && meta && (
                <div className="absolute right-0 top-9 z-20 w-56 rounded-xl border border-line bg-surface shadow-pop p-2 max-h-80 overflow-y-auto" onMouseLeave={() => setColsOpen(false)}>
                  {meta.columns.filter((c) => c.type !== 'id').map((c) => (
                    <label key={c.key} className="flex items-center gap-2 px-2 py-1 text-[13px] rounded hover:bg-raised cursor-pointer">
                      <input type="checkbox" checked={visible.some((v) => v.key === c.key)} onChange={() => toggleCol(c.key)} /> {c.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          {!compact && <Button size="sm" variant="ghost" icon={<Bookmark className="h-4 w-4" />} onClick={saveView} title="Save the current filters and sort">Save view</Button>}
          {can('reports.export') && !compact && <Button size="sm" variant="ghost" icon={<Download className="h-4 w-4" />} onClick={exportCsv} title="Export this view as CSV (recorded in the audit log)">CSV</Button>}
        </div>
      </div>
      {selectable && selected.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 bg-accent/5 border-b border-line text-sm">
          <span className="font-medium">{selected.length} selected</span>
          {selectable(selected, () => setSelected([]))}
        </div>
      )}
      {q.data?.piiMasked && meta?.columns.some((c) => c.pii) && (
        <div className="px-4 py-1.5 text-[11px] text-faint border-b border-line flex items-center gap-1.5"><EyeOff className="h-3 w-3" /> Personal data is masked for your role.</div>
      )}
      {q.isError ? <div className="p-4"><ErrorState error={q.error} /></div> : !meta ? <div className="p-4"><Loading rows={6} /></div> : (
        <div className={cx('overflow-x-auto', q.isFetching && 'opacity-70 transition-opacity')}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line bg-raised/40">
                {selectable && <th className="w-8 pl-4"><input type="checkbox" aria-label="Select all" checked={q.data.rows.length > 0 && q.data.rows.every((r: any) => selected.includes(r.id))} onChange={(e) => setSelected(e.target.checked ? q.data.rows.map((r: any) => r.id) : [])} /></th>}
                {visible.map((c) => (
                  <th key={c.key} scope="col" className={cx('text-left font-medium text-faint py-2 px-3 first:pl-4 whitespace-nowrap', ['money', 'number', 'percent', 'bps'].includes(c.type) && 'text-right')}>
                    {c.sortable ? (
                      <button className="inline-flex items-center gap-1 hover:text-ink" onClick={() => set({ sort: c.key, dir: sortKey === c.key && dir === 'desc' ? 'asc' : 'desc' }, false)}>
                        {c.label}{sortKey === c.key && (dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                      </button>
                    ) : c.label}
                  </th>
                ))}
                {rowActions && <th />}
              </tr>
            </thead>
            <tbody>
              {q.data.rows.length === 0 && <tr><td colSpan={visible.length + 2} className="text-faint py-10 text-sm"><div className="sticky left-0 w-[min(100%,calc(100vw-4rem))] text-center">No matching records.</div></td></tr>}
              {q.data.rows.map((r: any, i: number) => (
                <tr key={r.id ?? i} className="border-b border-line/60 last:border-0 hover:bg-raised/50 cursor-pointer" onClick={() => open(r)}>
                  {selectable && <td className="pl-4" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="Select row" checked={selected.includes(r.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, r.id] : selected.filter((x) => x !== r.id))} /></td>}
                  {visible.map((c) => <td key={c.key} className={cx('py-2 px-3 first:pl-4 align-top max-w-[320px]', ['money', 'number', 'percent', 'bps'].includes(c.type) && 'text-right')}><Cell type={c.type} value={r[c.key]} /></td>)}
                  {rowActions && <td className="pr-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>{rowActions(r)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {meta && (
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-line text-xs text-muted">
          <span className="num">{total ? `${num((page - 1) * pageSize + 1)}–${num(Math.min(page * pageSize, total))} of ${num(total)}` : '0 records'}</span>
          <div className="flex items-center gap-1">
            {!compact && (
              <Select aria-label="Rows per page" value={String(pageSize)} onChange={(e) => set({ pageSize: e.target.value })} className="h-7 text-xs">
                {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </Select>
            )}
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => set({ page: String(page - 1) }, false)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
            <Button size="sm" variant="ghost" disabled={page * pageSize >= total} onClick={() => set({ page: String(page + 1) }, false)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
      {record && meta && <RecordDrawer resource={resource} table={meta.rawTable!} id={record} title={meta.label} onClose={() => setRecord(null)} />}
    </Card>
  );
}

export const ResourceBadge = ({ n }: { n?: number }) => (n ? <Badge tone="warn">{n}</Badge> : null);
