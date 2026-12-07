import { useSearchParams } from 'react-router-dom';
import { RANGE_PRESETS, RANGE_LABELS, type RangePreset } from '@roomsir-cc/shared';

/** The date range lives in the URL so views are shareable and survive reloads. */
export function useRange() {
  const [sp, setSp] = useSearchParams();
  const preset = (RANGE_PRESETS as readonly string[]).includes(sp.get('range') ?? '') ? (sp.get('range') as RangePreset) : sp.get('from') ? ('custom' as const) : (localStorage.getItem('cc.range') as RangePreset) || '30d';
  const from = sp.get('from') ?? undefined;
  const to = sp.get('to') ?? undefined;
  const query = preset === 'custom' ? `from=${from}&to=${to}` : `range=${preset}`;
  const set = (p: RangePreset | { from: string; to: string }) => {
    const n = new URLSearchParams(sp);
    n.delete('range'); n.delete('from'); n.delete('to');
    if (typeof p === 'string') { n.set('range', p); localStorage.setItem('cc.range', p); }
    else { n.set('from', p.from); n.set('to', p.to); }
    setSp(n, { replace: true });
  };
  const label = preset === 'custom' ? `${from} – ${to}` : RANGE_LABELS[preset as RangePreset];
  return { preset, from, to, query, set, label };
}
