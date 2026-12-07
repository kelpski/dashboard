import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '@/lib/api';
import { AutoCell } from './Cell';
import { Button, Card, Drawer, ErrorState, Loading, Textarea } from './ui';
import { ago, dateTime, humanize } from '@/lib/format';

export function Notes({ entity, id, notes, invalidate }: { entity: string; id: string; notes: any[]; invalidate: unknown[] }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try { await post('/resources/notes', { entity, entityId: id, body: text }); setText(''); await qc.invalidateQueries({ queryKey: invalidate }); } finally { setBusy(false); }
  };
  return (
    <Card title="Internal notes" subtitle="Visible to the Control Center team only.">
      <div className="space-y-3">
        <div className="flex gap-2"><Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note…" aria-label="New note" /><Button onClick={add} loading={busy} disabled={!text.trim()}>Add</Button></div>
        {notes.length === 0 ? <p className="text-xs text-faint">No notes yet.</p> : notes.map((n) => (
          <div key={n.id} className="border-l-2 border-soft pl-3"><p className="text-sm whitespace-pre-wrap">{n.body}</p><p className="text-[11px] text-faint mt-0.5">{n.author ?? 'Unknown'} · {ago(n.created_at)}</p></div>
        ))}
      </div>
    </Card>
  );
}

export function History({ rows }: { rows: any[] }) {
  if (!rows?.length) return null;
  return (
    <Card title="Change history" subtitle="From the immutable audit log.">
      <ol className="space-y-2.5">
        {rows.map((h, i) => (
          <li key={i} className="text-sm">
            <p><span className="font-medium">{humanize(h.action)}</span> <span className="text-faint">by {h.admin_email ?? 'system'} · {dateTime(h.created_at)}</span></p>
            {h.reason && <p className="text-xs text-muted">Reason: {h.reason}</p>}
            {(h.before || h.after) && <details className="text-[11px] text-faint mt-0.5"><summary className="cursor-pointer">Details</summary><pre className="whitespace-pre-wrap break-all mt-1">{JSON.stringify({ before: h.before, after: h.after }, null, 1)}</pre></details>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Raw record view used by the database explorer and any table row without a dedicated page. */
export function RecordDrawer({ resource, table, id, title, onClose }: { resource: string; table: string; id: string; title: string; onClose: () => void }) {
  const key = ['record', resource, id];
  const q = useQuery({ queryKey: key, queryFn: () => api(`/resources/${resource}/record/${encodeURIComponent(id)}`) });
  return (
    <Drawer open onClose={onClose} title={`${title} · ${id.slice(0, 8)}`}>
      {q.isLoading ? <Loading rows={10} /> : q.isError ? <ErrorState error={q.error} /> : (
        <>
          <Card title="Record" subtitle="Secret columns are never returned. Personal data is masked without the customers.pii permission.">
            <dl className="grid grid-cols-[minmax(140px,auto)_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              {Object.entries(q.data.record).map(([k, v]) => {
                const rel = q.data.relations.find((r: any) => r.column === k);
                return (
                  <div key={k} className="contents">
                    <dt className="font-mono text-[12px] text-muted">{k}</dt>
                    <dd className="min-w-0 break-words"><AutoCell k={k} value={v} />{rel && v != null && <span className="text-[11px] text-faint ml-2">→ {rel.table}</span>}</dd>
                  </div>
                );
              })}
            </dl>
          </Card>
          <Notes entity={table} id={id} notes={q.data.notes} invalidate={key} />
          <History rows={q.data.history} />
        </>
      )}
    </Drawer>
  );
}

