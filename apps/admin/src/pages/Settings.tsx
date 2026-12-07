import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pencil } from 'lucide-react';
import { api, put } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ago, dateTime, humanize } from '@/lib/format';
import { Badge, Button, Card, Dialog, ErrorState, Field, Input, Loading, Note, PageHeader, Textarea, Toggle, cx } from '@/components/ui';

const show = (v: unknown) => (Array.isArray(v) ? (v.length ? v.join(', ') : '—') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v === '' || v == null ? '—' : typeof v === 'object' ? Object.entries(v as object).map(([k, x]) => `${humanize(k)}: ${x}`).join(' · ') : String(v));

function EditSetting({ s, onClose, onSaved }: { s: any; onClose: () => void; onSaved: () => void }) {
  const kind = Array.isArray(s.value) ? 'list' : typeof s.value === 'boolean' ? 'bool' : typeof s.value === 'number' ? 'number' : typeof s.value === 'object' && s.value ? 'json' : s.key.endsWith('.policy') ? 'long' : 'text';
  const [v, setV] = useState<any>(kind === 'list' ? s.value.join(', ') : kind === 'json' ? JSON.stringify(s.value, null, 2) : s.value);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const parse = () => kind === 'list' ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : kind === 'number' ? Number(v) : kind === 'json' ? JSON.parse(v) : v;
  return (
    <Dialog open onClose={onClose} title={s.label} wide={kind === 'long' || kind === 'json'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={reason.trim().length < 3} onClick={async () => {
        setBusy(true); setErr(null);
        try { await put(`/settings/${s.key}`, { value: parse(), reason }); onSaved(); onClose(); } catch (e: any) { setErr(e.details?.fields ? Object.values(e.details.fields).join(' ') : e.message); } finally { setBusy(false); }
      }}>Save version {s.version + 1}</Button></>}>
      <div className="space-y-4">
        <Note>Where it takes effect: {s.effect}</Note>
        {kind === 'bool' ? <label className="flex items-center justify-between text-sm"><span>{s.label}</span><Toggle checked={!!v} onChange={setV} label={s.label} /></label>
          : <Field label="Value" hint={kind === 'list' ? 'Comma separated' : undefined}>{(id) => kind === 'long' || kind === 'json' ? <Textarea id={id} rows={kind === 'json' ? 8 : 10} value={v} onChange={(e) => setV(e.target.value)} className={kind === 'json' ? 'font-mono text-xs' : ''} /> : <Input id={id} type={kind === 'number' ? 'number' : 'text'} value={v} onChange={(e) => setV(e.target.value)} />}</Field>}
        <Field label="Reason for this change">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Recorded in the audit log and version history" />}</Field>
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
      </div>
    </Dialog>
  );
}

function SettingHistory({ s, onClose }: { s: any; onClose: () => void }) {
  const q = useQuery({ queryKey: ['setting-history', s.key], queryFn: () => api(`/settings/${s.key}/history`) });
  return (
    <Dialog open onClose={onClose} title={`History · ${s.label}`} wide>
      {q.isLoading ? <Loading /> : q.data.versions.length === 0 ? <p className="text-sm text-faint">Still on the default value.</p> : (
        <ol className="space-y-2">{q.data.versions.map((v: any) => <li key={v.version} className="rounded-xl border border-line p-3 text-sm"><p className="font-medium">v{v.version} · {show(v.value)}</p><p className="text-xs text-faint mt-1">{dateTime(v.created_at)} · {v.changed_by} · “{v.reason}”</p></li>)}</ol>
      )}
    </Dialog>
  );
}

export function Settings() {
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api('/settings') });
  const [edit, setEdit] = useState<any>(null);
  const [hist, setHist] = useState<any>(null);
  const groups = q.data ? [...new Set<string>(q.data.settings.map((s: any) => s.group))] : [];
  return (
    <>
      <PageHeader eyebrow="Governance" title="Settings" description="Platform settings with a version history. Every change needs a reason and is audited. Each setting states where it takes effect today — some are references until the marketplace reads them." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="space-y-4">{groups.map((g) => (
          <Card key={g} title={g} pad={false}>
            <ul className="divide-y divide-line">{q.data.settings.filter((s: any) => s.group === g).map((s: any) => (
              <li key={s.key} className="flex flex-wrap items-start gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{s.label}{s.isDefault && <Badge className="ml-2">Default</Badge>}</p>
                  <p className={cx('text-sm mt-0.5 break-words', s.key.endsWith('.policy') ? 'text-muted line-clamp-2' : '')}>{show(s.value)}</p>
                  <p className="text-[11px] text-faint mt-1">{s.effect}{s.updatedAt ? ` · v${s.version}, ${ago(s.updatedAt)} by ${s.updatedBy}` : ''}</p>
                </div>
                <div className="flex gap-1">
                  {s.version > 0 && <Button size="sm" variant="ghost" icon={<History className="h-4 w-4" />} onClick={() => setHist(s)} aria-label={`History of ${s.label}`} />}
                  {can('settings.manage') && <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(s)}>Edit</Button>}
                </div>
              </li>))}</ul>
          </Card>))}</div>
      )}
      {edit && <EditSetting s={edit} onClose={() => setEdit(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['settings'] })} />}
      {hist && <SettingHistory s={hist} onClose={() => setHist(null)} />}
    </>
  );
}

export function Flags() {
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['flags'], queryFn: () => api('/settings/flags/all') });
  const [pending, setPending] = useState<{ key: string; environment: string; enabled: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const envs = ['development', 'staging', 'production'];
  const keys = q.data ? [...new Set<string>(q.data.flags.map((f: any) => f.key))] : [];
  return (
    <>
      <PageHeader eyebrow="Governance" title="Feature flags" description={q.data?.note ?? 'Turn features on or off per environment.'} />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <Card pad={false}>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-xs text-muted"><th className="text-left p-3 font-medium">Flag</th>{envs.map((e) => <th key={e} className="p-3 font-medium">{humanize(e)}{e === q.data.currentEnvironment && <Badge tone="info" className="ml-1">this</Badge>}</th>)}</tr></thead>
            <tbody>{keys.map((k) => {
              const rows = q.data.flags.filter((f: any) => f.key === k);
              return (
                <tr key={k} className="border-b border-line/60">
                  <td className="p-3"><p className="font-medium font-mono text-xs">{k}</p><p className="text-xs text-muted">{rows[0]?.description}</p></td>
                  {envs.map((e) => { const f = rows.find((r: any) => r.environment === e); return (
                    <td key={e} className="p-3 text-center">{f ? <span title={f.updated_by ? `Changed ${ago(f.updated_at)} by ${f.updated_by}` : undefined}><Toggle checked={f.enabled} disabled={!can('settings.manage')} label={`${k} in ${e}`} onChange={(enabled) => { setReason(''); setErr(null); setPending({ key: k, environment: e, enabled }); }} /></span> : '—'}</td>); })}
                </tr>);
            })}</tbody>
          </table>
        </Card>
      )}
      {pending && (
        <Dialog open onClose={() => setPending(null)} title={`${pending.enabled ? 'Enable' : 'Disable'} ${pending.key} in ${pending.environment}`}
          footer={<><Button onClick={() => setPending(null)}>Cancel</Button><Button variant={pending.environment === 'production' ? 'danger' : 'primary'} disabled={reason.trim().length < 3} onClick={async () => {
            try { await put(`/settings/flags/${pending.key}/${pending.environment}`, { enabled: pending.enabled, reason }); await qc.invalidateQueries({ queryKey: ['flags'] }); setPending(null); } catch (e: any) { setErr(e.message); }
          }}>Confirm</Button></>}>
          {pending.environment === 'production' && <Note tone="warn">This changes live behaviour for customers within about 30 seconds.</Note>}
          <div className="mt-3"><Field label="Reason">{(id) => <Input id={id} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field></div>
          {err && <p className="text-sm text-bad mt-2" role="alert">{err}</p>}
        </Dialog>
      )}
    </>
  );
}
