import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Select, Textarea, Toggle } from './ui';

export type FieldSpec = {
  key: string; label: string; type?: 'text' | 'textarea' | 'number' | 'money' | 'select' | 'date' | 'datetime' | 'bool' | 'email' | 'percentBps';
  options?: (string | { value: string; label: string })[]; required?: boolean; hint?: string; placeholder?: string; nullable?: boolean;
};

/** Converts form strings to API values: money in euros → integer cents, percentages → basis points, '' → null/omitted. */
function toApi(fields: FieldSpec[], v: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const f of fields) {
    const x = v[f.key];
    if (f.type === 'bool') { out[f.key] = !!x; continue; }
    if (x === '' || x == null) { if (f.nullable) out[f.key] = null; continue; }
    if (f.type === 'money') out[f.key] = Math.round(Number(String(x).replace(',', '.')) * 100);
    else if (f.type === 'percentBps') out[f.key] = Math.round(Number(String(x).replace(',', '.')) * 100);
    else if (f.type === 'number') out[f.key] = Number(x);
    else if (f.type === 'datetime') out[f.key] = new Date(x).toISOString();
    else out[f.key] = typeof x === 'string' ? x.trim() : x;
  }
  return out;
}

export function FormDialog({ open, onClose, title, fields, initial = {}, submitLabel = 'Save', onSubmit, description }: {
  open: boolean; onClose: () => void; title: string; fields: FieldSpec[]; initial?: Record<string, any>; submitLabel?: string; description?: string;
  onSubmit: (values: Record<string, any>) => Promise<unknown>;
}) {
  const [v, setV] = useState<Record<string, any>>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; fields?: Record<string, string> } | null>(null);
  useEffect(() => { if (open) { setV(initial); setErr(null); } }, [open]); // eslint-disable-line
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await onSubmit(toApi(fields, v)); onClose(); } catch (x: any) { setErr({ message: x.message, fields: x.details?.fields }); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={title} wide={fields.length > 6}>
      <form onSubmit={submit} className="space-y-4" id="form-dialog">
        {description && <p className="text-sm text-muted">{description}</p>}
        <div className={fields.length > 6 ? 'grid md:grid-cols-2 gap-4' : 'space-y-4'}>
          {fields.map((f) => (
            <div key={f.key} className={f.type === 'textarea' ? 'md:col-span-2' : ''}>
              {f.type === 'bool' ? (
                <label className="flex items-center justify-between gap-3 text-sm pt-6"><span>{f.label}</span><Toggle checked={!!v[f.key]} onChange={(x) => setV({ ...v, [f.key]: x })} label={f.label} /></label>
              ) : (
                <Field label={f.label + (f.required ? '' : ' (optional)')} hint={f.hint} error={err?.fields?.[f.key]}>
                  {(id) => f.type === 'textarea' ? <Textarea id={id} rows={3} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} required={f.required} placeholder={f.placeholder} />
                    : f.type === 'select' ? (
                      <Select id={id} className="w-full" value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} required={f.required}>
                        {!f.required && <option value="">—</option>}
                        {f.options!.map((o) => typeof o === 'string' ? <option key={o} value={o}>{o.replace(/_/g, ' ')}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
                      </Select>
                    ) : (
                      <Input id={id} type={f.type === 'money' || f.type === 'percentBps' ? 'text' : f.type === 'datetime' ? 'datetime-local' : f.type ?? 'text'} inputMode={f.type === 'money' || f.type === 'number' || f.type === 'percentBps' ? 'decimal' : undefined}
                        value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} required={f.required} placeholder={f.placeholder ?? (f.type === 'money' ? '0.00 €' : f.type === 'percentBps' ? '15' : undefined)} />
                    )}
                </Field>
              )}
            </div>
          ))}
        </div>
        {err && !err.fields && <p className="text-sm text-bad" role="alert">{err.message}</p>}
        {err?.fields && <p className="text-sm text-bad" role="alert">Please check the highlighted fields.</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{submitLabel}</Button></div>
      </form>
    </Dialog>
  );
}
