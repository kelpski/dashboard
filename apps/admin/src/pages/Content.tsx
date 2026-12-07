import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, History, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import { api, post, put } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ago, dateTime } from '@/lib/format';
import { Badge, Button, Card, Dialog, ErrorState, Field, Input, Loading, Note, PageHeader, Tabs, Textarea, Toggle, cx } from '@/components/ui';

type FieldDef = { key: string; label: string; kind: 'text' | 'textarea' | 'link' | 'list' | 'bool'; max?: number; itemFields?: FieldDef[] };

function FieldEditor({ f, value, onChange, disabled }: { f: FieldDef; value: any; onChange: (v: any) => void; disabled: boolean }) {
  if (f.kind === 'bool') return <label className="flex items-center justify-between text-sm"><span>{f.label}</span><Toggle checked={!!value} onChange={onChange} label={f.label} disabled={disabled} /></label>;
  if (f.kind === 'list') {
    const items: any[] = value ?? [];
    return (
      <div className="space-y-2">
        <p className="text-[13px] font-medium">{f.label}</p>
        {items.map((it, i) => (
          <div key={i} className="rounded-xl border border-line p-3 space-y-2 relative">
            <button disabled={disabled} className="absolute right-2 top-2 text-faint hover:text-bad" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Remove item"><Trash2 className="h-3.5 w-3.5" /></button>
            {f.itemFields!.map((sf) => <FieldEditor key={sf.key} f={sf} value={it[sf.key]} disabled={disabled} onChange={(v) => onChange(items.map((x, j) => (j === i ? { ...x, [sf.key]: v } : x)))} />)}
          </div>
        ))}
        <Button size="sm" disabled={disabled} icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onChange([...items, Object.fromEntries(f.itemFields!.map((x) => [x.key, '']))])}>Add</Button>
      </div>
    );
  }
  const len = String(value ?? '').length;
  return (
    <Field label={f.label} hint={f.max ? <span className={len > f.max ? 'text-bad' : ''}>{len}/{f.max}</span> : f.kind === 'link' ? 'https://…, mailto:… or a site path starting with /' : undefined}>
      {(id) => f.kind === 'textarea' ? <Textarea id={id} rows={3} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} /> : <Input id={id} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

function Preview({ block, data }: { block: any; data: any }) {
  if (block.key === 'marketing.hero') return (
    <div className="rounded-xl bg-teal text-ivory p-8"><p className="font-display text-3xl leading-tight">{data.headline || <span className="opacity-40">Headline</span>}</p><p className="mt-2 text-ivory/70 text-sm max-w-md">{data.subline}</p><span className="inline-block mt-4 rounded-full bg-mint text-teal px-4 py-1.5 text-sm font-semibold">{data.ctaLabel}</span></div>
  );
  if (block.key === 'marketing.banner' || block.key === 'marketplace.announcement') return data.enabled ? <div className={cx('rounded-lg px-4 py-2 text-sm text-center', data.tone === 'warning' ? 'bg-warn/15 text-warn' : 'bg-teal text-ivory')}>{data.text}</div> : <p className="text-xs text-faint">Hidden (not enabled).</p>;
  if (block.key === 'marketing.faq') return <div className="space-y-2">{(data.items ?? []).map((i: any, k: number) => <details key={k} className="rounded-lg border border-line p-3"><summary className="text-sm font-medium cursor-pointer">{i.q}</summary><p className="text-sm text-muted mt-1">{i.a}</p></details>)}</div>;
  return <pre className="text-xs bg-raised rounded-lg p-3 overflow-auto">{JSON.stringify(data, null, 2)}</pre>;
}

function BlockEditor({ block, onSaved }: { block: any; onSaved: () => void }) {
  const { can } = useSession();
  const [data, setData] = useState<any>(block.draft);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [versions, setVersions] = useState(false);
  useEffect(() => setData(block.draft), [block.key, block.draftUpdatedAt]); // eslint-disable-line
  const dirty = JSON.stringify(data) !== JSON.stringify(block.draft);
  const run = async (what: string, fn: () => Promise<unknown>) => { setBusy(what); setErr(null); try { await fn(); onSaved(); } catch (e: any) { setErr(e.details?.fields ? `${e.message} (${Object.keys(e.details.fields).join(', ')})` : e.message); } finally { setBusy(null); } };
  const editable = can('marketing.manage');
  return (
    <Card title={<span className="flex items-center gap-2">{block.label}{block.publishedVersion ? <Badge tone="ok">v{block.publishedVersion} live</Badge> : <Badge>Never published</Badge>}{(block.hasUnpublishedChanges || dirty) && <Badge tone="warn">Unpublished changes</Badge>}</span>} subtitle={block.help}
      action={<div className="flex gap-1"><Button size="sm" variant="ghost" icon={<Eye className="h-4 w-4" />} onClick={() => setPreview(true)}>Preview</Button><Button size="sm" variant="ghost" icon={<History className="h-4 w-4" />} onClick={() => setVersions(true)}>Versions</Button></div>}>
      <div className="space-y-4">
        {block.fields.map((f: FieldDef) => <FieldEditor key={f.key} f={f} value={data?.[f.key]} disabled={!editable} onChange={(v) => setData({ ...data, [f.key]: v })} />)}
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
          <p className="text-[11px] text-faint">{block.draftUpdatedAt ? `Draft saved ${ago(block.draftUpdatedAt)} by ${block.draftBy}` : 'Not saved yet'}{block.publishedAt ? ` · published ${dateTime(block.publishedAt)} by ${block.publishedBy}` : ''}</p>
          <div className="flex gap-2">
            {editable && <Button disabled={!dirty} loading={busy === 'save'} onClick={() => run('save', () => put(`/marketing/content/${block.key}`, data))}>Save draft</Button>}
            {can('content.publish') && <Button variant="primary" icon={<Send className="h-4 w-4" />} disabled={dirty || !block.hasUnpublishedChanges} loading={busy === 'publish'} onClick={() => run('publish', () => post(`/marketing/content/${block.key}/publish`, {}))}>Publish</Button>}
          </div>
        </div>
      </div>
      <Dialog open={preview} onClose={() => setPreview(false)} title={`Preview · ${block.label}`} wide><Preview block={block} data={data} /><Note>Approximate preview. The live site renders this with its own styles and falls back to built-in copy for blocks never published.</Note></Dialog>
      {versions && <Versions block={block} onClose={() => setVersions(false)} onRestored={onSaved} />}
    </Card>
  );
}

function Versions({ block, onClose, onRestored }: { block: any; onClose: () => void; onRestored: () => void }) {
  const { can } = useSession();
  const q = useQuery({ queryKey: ['content-versions', block.key], queryFn: () => api(`/marketing/content/${block.key}/versions`) });
  return (
    <Dialog open onClose={onClose} title={`Versions · ${block.label}`} wide>
      {q.isLoading ? <Loading /> : q.data.versions.length === 0 ? <p className="text-sm text-faint">No published versions yet.</p> : (
        <ol className="space-y-2">{q.data.versions.map((v: any) => (
          <li key={v.version} className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between"><p className="text-sm font-medium">Version {v.version} <span className="text-faint font-normal">· {dateTime(v.created_at)} · {v.published_by}</span></p>
              {can('marketing.manage') && <Button size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={async () => { await post(`/marketing/content/${block.key}/restore/${v.version}`, {}); onRestored(); onClose(); }}>Restore to draft</Button>}</div>
            <pre className="mt-2 text-[11px] text-muted whitespace-pre-wrap break-all max-h-32 overflow-auto">{JSON.stringify(v.data, null, 1)}</pre>
          </li>))}</ol>
      )}
      <Note>Restoring copies the version into the draft. Publish it to make it live — this keeps a complete trail.</Note>
    </Dialog>
  );
}

export function Content() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['content'], queryFn: () => api('/marketing/content') });
  const [site, setSite] = useState<'marketing' | 'marketplace'>('marketing');
  return (
    <>
      <PageHeader eyebrow="Marketing" title="Website content" description="Edit copy on roomsir.com and the marketplace without a deployment. Content is plain, validated text — no HTML or scripts — so publishing can never break or inject code into the sites."
        actions={<Tabs value={site} onChange={setSite} items={[{ value: 'marketing', label: 'roomsir.com' }, { value: 'marketplace', label: 'Marketplace' }]} />} />
      <div className="mb-4"><Note>Workflow: edit → save draft → preview → publish. Each publish creates a version you can restore. 3D scenes, layout and animation stay in code and ship through GitHub.</Note></div>
      {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="grid gap-4 xl:grid-cols-2">{q.data.blocks.filter((b: any) => b.site === site).map((b: any) => <BlockEditor key={b.key} block={b} onSaved={() => qc.invalidateQueries({ queryKey: ['content'] })} />)}</div>
      )}
    </>
  );
}
