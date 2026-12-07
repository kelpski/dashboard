import { Check, Minus } from 'lucide-react';
import { Status } from './ui';
import { bps, date, dateTime, guessFormat, money, num, pct } from '@/lib/format';

/** Renders one value by column type. Strings are always rendered as text (never HTML). */
export function Cell({ type, value }: { type: string; value: unknown }) {
  if (value === null || value === undefined || value === '') return <span className="text-faint">—</span>;
  switch (type) {
    case 'money': return <span className="num">{money(value as number)}</span>;
    case 'number': return <span className="num">{num(value as number)}</span>;
    case 'percent': return <span className="num">{pct(value as number)}</span>;
    case 'bps': return <span className="num">{bps(Number(value))}</span>;
    case 'date': return <span className="num whitespace-nowrap">{date(value)}</span>;
    case 'datetime': return <span className="num whitespace-nowrap">{dateTime(value)}</span>;
    case 'status': return <Status value={String(value)} />;
    case 'bool': return value ? <Check className="h-4 w-4 text-ok" aria-label="Yes" /> : <Minus className="h-4 w-4 text-faint" aria-label="No" />;
    case 'id': return <span className="font-mono text-xs text-muted">{String(value).slice(0, 8)}</span>;
    case 'json': return <code className="font-mono text-[11px] text-muted line-clamp-2 break-all">{JSON.stringify(value)}</code>;
    default: return <span className="line-clamp-2 break-words">{String(value)}</span>;
  }
}

export function AutoCell({ k, value }: { k: string; value: unknown }) {
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) return <Cell type="json" value={value} />;
  const g = guessFormat(k, value);
  if (g === 'date') return <Cell type="datetime" value={value} />;
  if (/status|state|outcome|kind$/.test(k) && typeof value === 'string' && value.length < 30) return <Cell type="status" value={value} />;
  return <Cell type={g} value={value} />;
}
