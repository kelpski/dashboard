import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ago, dateTime } from '@/lib/format';
import { DataTable } from '@/components/DataTable';
import { Badge, Button, Card, ErrorState, Field, Input, KV, Loading, Note, PageHeader, Status } from '@/components/ui';

export function Security() {
  const { session } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['security'], queryFn: () => api('/auth/security') });
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const change = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { await post('/auth/password', { current: cur, next }); setCur(''); setNext(''); setMsg({ ok: true, text: 'Password changed. Your other sessions were signed out.' }); qc.invalidateQueries({ queryKey: ['security'] }); }
    catch (x: any) { setMsg({ ok: false, text: x.details?.fields?.next ?? x.message }); } finally { setBusy(false); }
  };
  const a = session!.admin!;
  return (
    <>
      <PageHeader eyebrow="Account" title="My security" description={`${a.fullName} · ${a.email}`} />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Two-factor authentication">
            <KV items={[['Status', <Badge tone="ok" key="s">Enabled</Badge>], ['Since', dateTime(q.data.mfaEnabledAt)], ['Recovery codes left', q.data.recoveryCodesLeft]]} />
            {q.data.recoveryCodesLeft <= 3 && <div className="mt-3"><Note tone="warn">Few recovery codes left. Ask an owner or super admin to reset your 2FA to generate new ones.</Note></div>}
          </Card>
          <Card title="Change password" subtitle={q.data.passwordChangedAt ? `Last changed ${ago(q.data.passwordChangedAt)}` : undefined}>
            <form onSubmit={change} className="space-y-3">
              <Field label="Current password">{(id) => <Input id={id} type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required />}</Field>
              <Field label="New password" hint="At least 12 characters. A passphrase works well.">{(id) => <Input id={id} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={12} />}</Field>
              {msg && <p className={msg.ok ? 'text-sm text-ok' : 'text-sm text-bad'} role="status">{msg.text}</p>}
              <Button type="submit" variant="primary" loading={busy}>Change password</Button>
            </form>
          </Card>
          <Card title="Active sessions" pad={false} className="lg:col-span-2">
            <DataTable rows={q.data.sessions} columns={['current', 'ip', 'user_agent', 'created_at', 'last_seen_at', 'expires_at', 'id']} labels={{ current: '', id: '' }}
              render={{
                current: (r) => r.current ? <Badge tone="info">This device</Badge> : null,
                user_agent: (r) => <span className="text-xs text-faint line-clamp-1 max-w-sm">{r.user_agent}</span>,
                id: (r) => r.current ? null : <Button size="sm" onClick={async () => { await post(`/auth/sessions/${r.id}/revoke`); qc.invalidateQueries({ queryKey: ['security'] }); }}>Sign out</Button>,
              }} />
          </Card>
          <Card title="Recent sign-ins" pad={false} className="lg:col-span-2"><DataTable rows={q.data.logins} render={{ outcome: (r) => <Status value={r.outcome} />, user_agent: (r) => <span className="text-xs text-faint line-clamp-1 max-w-sm">{r.user_agent}</span> }} /></Card>
        </div>
      )}
    </>
  );
}
