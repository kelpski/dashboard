import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { AutoCell } from './Cell';
import { cx } from './ui';
import { humanize } from '@/lib/format';

/** Client-side table for API result arrays (already aggregated and bounded server-side). */
export function DataTable({ rows, columns, labels, render, empty = 'No rows.', onRow, maxHeight }: {
  rows: any[] | null | undefined; columns?: string[]; labels?: Record<string, string>; render?: Record<string, (r: any) => ReactNode>;
  empty?: string; onRow?: (r: any) => void; maxHeight?: number;
}) {
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null);
  const cols = columns ?? (rows?.[0] ? Object.keys(rows[0]).filter((k) => !/^id$|_id$/.test(k)) : []);
  const sorted = useMemo(() => {
    if (!rows || !sort) return rows ?? [];
    return [...rows].sort((a, b) => {
      const x = a[sort.k], y = b[sort.k];
      const nx = Number(x), ny = Number(y);
      const c = !isNaN(nx) && !isNaN(ny) && x !== null && y !== null ? nx - ny : String(x ?? '').localeCompare(String(y ?? ''));
      return c * sort.dir;
    });
  }, [rows, sort]);
  if (!rows?.length) return <p className="text-xs text-faint py-6 text-center">{empty}</p>;
  return (
    <div className="overflow-auto -mx-5 px-5" style={{ maxHeight }}>
      <table className="w-full text-[13px]">
        <thead className="sticky top-0 bg-surface z-[1]">
          <tr className="border-b border-line">
            {cols.map((k) => (
              <th key={k} scope="col" className="text-left font-medium text-faint py-2 pr-4 whitespace-nowrap">
                <button className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort(sort?.k === k ? { k, dir: sort.dir === 1 ? -1 : 1 } : { k, dir: -1 })}>
                  {labels?.[k] ?? humanize(k)}
                  {sort?.k === k && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.id ?? i} onClick={onRow ? () => onRow(r) : undefined} className={cx('border-b border-line/60 last:border-0', onRow && 'cursor-pointer hover:bg-raised/60')}>
              {cols.map((k) => <td key={k} className="py-2 pr-4 align-top max-w-[360px]">{render?.[k] ? render[k](r) : <AutoCell k={k} value={r[k]} />}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
