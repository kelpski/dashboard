import { format as fmtDate, formatDistanceToNowStrict, isValid } from 'date-fns';

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eurShort = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('en-IE');
const compact = new Intl.NumberFormat('en-IE', { notation: 'compact', maximumFractionDigits: 1 });

/** Money is always integer cents from the API. */
export const money = (cents: number | string | null | undefined, short = false) =>
  cents == null || cents === '' ? '—' : (short && Math.abs(Number(cents)) >= 100_000_00 ? eurShort : eur).format(Number(cents) / 100);
export const num = (n: number | string | null | undefined, short = false) => (n == null || n === '' ? '—' : (short && Math.abs(Number(n)) >= 10_000 ? compact : int).format(Number(n)));
export const pct = (n: number | string | null | undefined, digits = 1) => (n == null || n === '' ? '—' : `${Number(n).toFixed(digits)}%`);
export const bps = (n: number | null | undefined) => (n == null ? '—' : `${(n / 100).toFixed(n % 100 ? 2 : 0)}%`);
export const bytes = (n: number | string | null | undefined) => {
  if (n == null) return '—';
  let v = Number(n);
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${u[i]}`;
};
const toDate = (d: unknown) => (d instanceof Date ? d : typeof d === 'string' || typeof d === 'number' ? new Date(d) : null);
export const date = (d: unknown, f = 'd MMM yyyy') => { const x = toDate(d); return x && isValid(x) ? fmtDate(x, f) : '—'; };
export const dateTime = (d: unknown) => date(d, 'd MMM yyyy, HH:mm');
export const ago = (d: unknown) => { const x = toDate(d); return x && isValid(x) ? `${formatDistanceToNowStrict(x)} ago` : '—'; };
export const humanize = (s: string | null | undefined) => (s ? s.replace(/[_.]/g, ' ').replace(/\b\w/, (c) => c.toUpperCase()) : '—');

export type Fmt = 'money' | 'number' | 'percent' | 'duration' | 'count' | 'bps' | 'text';
export function formatValue(v: unknown, f: string | undefined) {
  if (v == null) return '—';
  switch (f) {
    case 'money': return money(v as number);
    case 'percent': return pct(v as number);
    case 'duration': return `${Number(v).toFixed(1)} days`;
    case 'bps': return bps(v as number);
    case 'number': case 'count': return num(v as number);
    default: return String(v);
  }
}

/** Guesses how to show a column from its key, for API tables without explicit metadata. */
export function guessFormat(key: string, sample: unknown): Fmt | 'date' | 'bool' {
  const k = key.toLowerCase();
  if (typeof sample === 'boolean') return 'bool';
  if (/(_at|_on|^at$|date|^day$|^t$|cohort|^hour$|last_activity|last_success|next_run)$/.test(k) || /^\d{4}-\d{2}-\d{2}T/.test(String(sample ?? ''))) return 'date';
  if (/_bps$|^bps$/.test(k)) return 'bps';
  if (/(rate|_pct|^ctr$|percent)$/.test(k)) return 'percent';
  if (/(amount|total|gross|revenue|commission|spent|spend|fee|fees|gbv|balance|price|earnings|deposit|refund|payout|cost|value_per|avg_value|cpc|cac|profit|net)$/.test(k) && typeof sample !== 'string') return 'money';
  if (/(amount|total|gross|revenue|commission|spent|spend|gbv|cpc|cac|profit)$/.test(k) && /^-?\d+$/.test(String(sample ?? ''))) return 'money';
  if (typeof sample === 'number' || /^-?\d+(\.\d+)?$/.test(String(sample ?? ''))) return 'number';
  return 'text';
}
