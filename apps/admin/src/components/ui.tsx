import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { AlertTriangle, Info, Loader2, PlugZap, X } from 'lucide-react';
import { humanize } from '@/lib/format';

export const cx = clsx;

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...p }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        variant === 'primary' && 'bg-accent text-accent-ink hover:opacity-90',
        variant === 'secondary' && 'bg-surface border border-line text-ink hover:bg-raised',
        variant === 'ghost' && 'text-muted hover:text-ink hover:bg-raised',
        variant === 'danger' && 'bg-bad text-white hover:opacity-90',
        className,
      )}
      {...p}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function Card({ title, action, children, className, pad = true, subtitle }: { title?: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('rounded-2xl border border-line bg-surface shadow-card animate-in min-w-0', className)}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-2">
          <div className="min-w-0">
            {title && <h3 className="text-[13px] font-semibold tracking-wide text-ink">{title}</h3>}
            {subtitle && <p className="text-xs text-faint mt-0.5">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cx(pad && 'px-5 pb-5', !title && !action && pad && 'pt-5')}>{children}</div>
    </section>
  );
}

const TONES: Record<string, string> = {
  ok: 'bg-ok/12 text-ok ring-ok/25', warn: 'bg-warn/12 text-warn ring-warn/25', bad: 'bg-bad/12 text-bad ring-bad/25',
  info: 'bg-info/10 text-info ring-info/25', neutral: 'bg-raised text-muted ring-line',
};
export function Badge({ tone = 'neutral', children, className }: { tone?: keyof typeof TONES | string; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap', TONES[tone] ?? TONES.neutral, className)}>{children}</span>;
}

/** Maps any status string from the platform to a tone. */
export function toneOf(s: string | null | undefined): string {
  const v = (s ?? '').toLowerCase();
  if (/^(active|paid|succeeded|completed|done|approved|operational|connected|configured|published|resolved|delivered|returned|receiving|success|documented|live|accepted|won|mfa_enrolled|password_ok|verified)$/.test(v)) return 'ok';
  if (/^(pending|scheduled|in_progress|under_review|awaiting.*|draft|requested|open|new|invited|degraded|processing|running|waiting.*|test|contacted|negotiating|partial|via_github|managed_by_marketplace)$/.test(v)) return 'warn';
  if (/^(failed|rejected|suspended|cancelled|canceled|down|expired|overdue|lost|blocked|disputed|bad_password|mfa_failed|locked|error|critical|deleted)$/.test(v)) return 'bad';
  if (/not_configured|not_available|unknown/.test(v)) return 'neutral';
  return 'info';
}
export const Status = ({ value }: { value: string | null | undefined }) => (value ? <Badge tone={toneOf(value)}>{humanize(value)}</Badge> : <span className="text-faint">—</span>);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cx('h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20', className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cx('w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20', className)} {...p} />;
});
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx('h-9 rounded-lg border border-line bg-surface px-2.5 text-sm focus:border-accent focus:outline-none', className)} {...p}>{children}</select>;
}
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium text-ink">{label}</label>
      {children(id)}
      {error ? <p className="text-xs text-bad">{error}</p> : hint ? <p className="text-xs text-faint">{hint}</p> : null}
    </div>
  );
}
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-accent' : 'bg-line')}>
      <span className={cx('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-4 w-4 animate-spin text-faint', className)} />;
}
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-md bg-raised', className)} />;
}
export function Loading({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2" aria-busy="true">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8" />)}</div>;
}
export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      <div className="text-faint mb-2">{icon ?? <Info className="h-5 w-5" />}</div>
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="text-xs text-faint mt-1 max-w-md">{children}</div>}
    </div>
  );
}
export function ErrorState({ error }: { error: unknown }) {
  const e = error as any;
  if (e?.status === 403) return <Empty title="Not available for your role" icon={<AlertTriangle className="h-5 w-5" />}>Ask an owner if you need access.</Empty>;
  return <Empty title="Could not load this data" icon={<AlertTriangle className="h-5 w-5 text-bad" />}>{e?.message ?? String(e)}</Empty>;
}
export function NotConfigured({ name, requirements, children }: { name: string; requirements?: string | null; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-raised/40 p-5 flex gap-3">
      <PlugZap className="h-5 w-5 text-faint shrink-0 mt-0.5" />
      <div className="text-sm">
        <p className="font-medium">{name} is not connected</p>
        <p className="text-muted mt-0.5">No data is shown rather than estimates. {children}</p>
        {requirements && <p className="text-xs text-faint mt-2">Needs: <code className="font-mono">{requirements}</code> · see docs/integrations.md</p>}
      </div>
    </div>
  );
}
export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return (
    <div className={cx('flex gap-2 rounded-xl px-3.5 py-2.5 text-xs', tone === 'warn' ? 'bg-warn/10 text-warn' : 'bg-raised text-muted')}>
      {tone === 'warn' ? <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" /> : <Info className="h-3.5 w-3.5 shrink-0 mt-px" />}
      <div>{children}</div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[] }) {
  return (
    <div role="tablist" className="inline-flex rounded-xl bg-raised p-1 gap-0.5 overflow-x-auto max-w-full">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}
          className={cx('px-3 h-7 rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors', value === i.value ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}
function useFocusTrap(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>('input,textarea,select,button:not([data-close])')?.focus();
    return () => prev?.focus();
  }, [open]);
  return ref;
}

export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEscape(onClose);
  const ref = useFocusTrap(open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[10vh] bg-charcoal/40 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" className={cx('w-full rounded-2xl bg-surface border border-line shadow-pop animate-in', wide ? 'max-w-2xl' : 'max-w-md')}>
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="font-display text-lg">{title}</h2>
          <button data-close onClick={onClose} className="text-faint hover:text-ink" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-5 py-4 space-y-4 max-h-[65vh] overflow-y-auto">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-5 pb-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  useEscape(onClose);
  const ref = useFocusTrap(open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end bg-charcoal/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" className="h-full w-full max-w-2xl bg-bg border-l border-line shadow-pop flex flex-col animate-slide">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-line bg-surface">
          <h2 className="font-display text-xl truncate">{title}</h2>
          <div className="flex items-center gap-2">{actions}<button data-close onClick={onClose} className="text-faint hover:text-ink" aria-label="Close"><X className="h-5 w-5" /></button></div>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Confirmation with a mandatory reason, for consequential actions. */
export function ReasonDialog({ open, onClose, title, description, confirmLabel = 'Confirm', danger, onConfirm, requireReason = true, children }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode; confirmLabel?: string; danger?: boolean; requireReason?: boolean;
  onConfirm: (reason: string) => Promise<unknown>; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setReason(''); setErr(null); } }, [open]);
  const go = async () => {
    setBusy(true); setErr(null);
    try { await onConfirm(reason.trim()); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={title}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={requireReason && reason.trim().length < 3} onClick={go}>{confirmLabel}</Button></>}>
      {description && <div className="text-sm text-muted">{description}</div>}
      {children}
      {requireReason && <Field label="Reason (recorded in the audit log)">{(id) => <Textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />}</Field>}
      {err && <p className="text-sm text-bad">{err}</p>}
    </Dialog>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] uppercase tracking-[0.14em] text-faint font-semibold mb-1">{eyebrow}</p>}
        <h1 className="font-display text-[28px] leading-tight tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted mt-1 max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: 'bad' | 'warn' | 'ok' }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted truncate">{label}</p>
      <p className={cx('num text-xl font-semibold mt-0.5 truncate', tone === 'bad' && 'text-bad', tone === 'warn' && 'text-warn', tone === 'ok' && 'text-ok')}>{value}</p>
      {hint && <p className="text-[11px] text-faint mt-0.5">{hint}</p>}
    </div>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(120px,auto)_1fr] gap-x-4 gap-y-2 text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v ?? <span className="text-faint">—</span>}</dd></div>
      ))}
    </dl>
  );
}
