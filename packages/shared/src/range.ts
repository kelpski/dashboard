/** Reporting periods. All boundaries are computed in UTC on the server. */
export const RANGE_PRESETS = ['today', 'yesterday', '7d', '30d', '90d', 'month', 'quarter', 'year', 'all'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const RANGE_LABELS: Record<RangePreset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  month: 'This month',
  quarter: 'This quarter',
  year: 'This year',
  all: 'All time',
};

export interface Range {
  from: Date;
  to: Date; // exclusive
  prevFrom: Date | null;
  prevTo: Date | null;
  bucket: 'hour' | 'day' | 'week' | 'month';
}

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

function bucketFor(ms: number): Range['bucket'] {
  if (ms <= 2 * DAY) return 'hour';
  if (ms <= 120 * DAY) return 'day';
  if (ms <= 730 * DAY) return 'week';
  return 'month';
}

/**
 * Resolves a preset (or a custom from/to pair, ISO dates, `to` inclusive) into
 * a [from, to) window plus the equally long previous window for comparison.
 */
export function resolveRange(preset: string | undefined, custom?: { from?: string; to?: string }, now = new Date(), allFrom = new Date('2024-01-01T00:00:00Z')): Range {
  const today = startOfDay(now);
  let from: Date;
  let to: Date;
  if (custom?.from && custom?.to) {
    from = startOfDay(new Date(custom.from));
    to = new Date(startOfDay(new Date(custom.to)).getTime() + DAY);
    if (!(from < to) || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new Error('Invalid date range');
  } else {
    const p = (RANGE_PRESETS as readonly string[]).includes(preset ?? '') ? (preset as RangePreset) : '30d';
    to = new Date(today.getTime() + DAY);
    switch (p) {
      case 'today': from = today; break;
      case 'yesterday': from = new Date(today.getTime() - DAY); to = today; break;
      case '7d': from = new Date(to.getTime() - 7 * DAY); break;
      case '30d': from = new Date(to.getTime() - 30 * DAY); break;
      case '90d': from = new Date(to.getTime() - 90 * DAY); break;
      case 'month': from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)); break;
      case 'quarter': from = new Date(Date.UTC(today.getUTCFullYear(), Math.floor(today.getUTCMonth() / 3) * 3, 1)); break;
      case 'year': from = new Date(Date.UTC(today.getUTCFullYear(), 0, 1)); break;
      case 'all': from = allFrom; break;
    }
    if (p === 'all') return { from, to, prevFrom: null, prevTo: null, bucket: bucketFor(to.getTime() - from.getTime()) };
  }
  const len = to.getTime() - from.getTime();
  return { from, to, prevFrom: new Date(from.getTime() - len), prevTo: from, bucket: bucketFor(len) };
}

/** Percentage change, or null when there is no meaningful base. */
export function pctChange(cur: number | null, prev: number | null): number | null {
  if (cur == null || prev == null) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}
