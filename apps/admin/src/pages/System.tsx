import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleDashed, ExternalLink, RefreshCw, XCircle } from 'lucide-react';
import { api, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ago, bytes, dateTime, num, pct } from '@/lib/format';
import { DataTable } from '@/components/DataTable';
import { FormDialog } from '@/components/FormDialog';
import { Badge, Button, Card, ErrorState, KV, Loading, Note, NotConfigured, PageHeader, ReasonDialog, Stat, Status, cx } from '@/components/ui';

const useSys = (p: string, refetch?: number) => useQuery({ queryKey: ['system', p], queryFn: () => api(`/system/${p}`), refetchInterval: refetch });

export function Health() {
  const q = useSys('health', 60_000);
  const qc = useQueryClient();
  const { can } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageHeader eyebrow="Platform" title="System health" description={q.data?.schedule ?? 'Uptime and response times for every Roomsir service.'}
        actions={can('system.operate') && <Button icon={<RefreshCw className={cx('h-4 w-4', busy && 'animate-spin')} />} loading={busy} onClick={async () => { setBusy(true); try { await post('/system/health/run'); await qc.invalidateQueries({ queryKey: ['system', 'health'] }); } finally { setBusy(false); } }}>Run checks now</Button>} />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {q.data.services.map((s: any) => {
              const st = s.configured ? s.latest?.status ?? 'unknown' : 'not_configured';
              const I = st === 'operational' ? CheckCircle2 : st === 'down' ? XCircle : CircleDashed;
              const hist = q.data.history.filter((h: any) => h.service === s.key).slice(-48);
              return (
                <Card key={s.key}>
                  <div className="flex items-start gap-3">
                    <I className={cx('h-5 w-5 mt-0.5', st === 'operational' ? 'text-ok' : st === 'down' ? 'text-bad' : st === 'degraded' ? 'text-warn' : 'text-faint')} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{s.name}</p>
                      <div className="flex items-center gap-2 mt-1"><Status value={st} />{s.latest?.response_ms != null && <span className="text-xs text-faint num">{s.latest.response_ms} ms</span>}</div>
                      <p className="text-[11px] text-faint mt-1">{s.latest ? `Checked ${ago(s.latest.checked_at)}` : s.configured ? 'Not checked yet' : 'No URL configured'}{s.latest?.detail ? ` · ${s.latest.detail}` : ''}</p>
                      {s.configured && hist.length > 0 && <div className="flex gap-[2px] mt-2" aria-label="Last 48 hours">{hist.map((h: any, i: number) => <span key={i} title={`${dateTime(h.hour)} · ${h.failures}/${h.checks} failed · ${h.avg_ms ?? '—'} ms`} className={cx('h-5 flex-1 rounded-[2px]', h.failures === 0 ? 'bg-ok/60' : h.failures < h.checks ? 'bg-warn/70' : 'bg-bad/70')} />)}</div>}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
          <Card title="Incidents (failed checks, last 30 days)"><DataTable rows={q.data.incidents} empty="No incidents recorded." /></Card>
        </div>
      )}
    </>
  );
}

export function Integrations() {
  const q = useSys('integrations');
  return (
    <>
      <PageHeader eyebrow="Platform" title="Integrations" description="Every external connection, its status and what it needs. Credentials are configured on the server and never shown here." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {q.data.integrations.map((i: any) => (
            <Card key={i.key}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-semibold">{i.name}</p>{i.mode && <Badge tone={i.mode === 'live' ? 'bad' : 'neutral'} className="mt-1">{i.mode} mode</Badge>}</div>
                <Status value={i.status} />
              </div>
              <div className="mt-3"><KV items={[['Last activity', i.lastSync ? `${ago(i.lastSync)}` : null], ['Freshness', i.freshness], ['Access', i.permissions], ['Needs', i.requirements], ['Issues', i.errors ? <span className="text-bad">{i.errors}</span> : null]].filter(([, v]) => v) as any} /></div>
              {i.dashboard && <a href={i.dashboard} target="_blank" rel="noreferrer noopener" className="mt-2 inline-flex items-center gap-1 text-xs text-accent">Open dashboard <ExternalLink className="h-3 w-3" /></a>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

export function Workflows() {
  const q = useSys('workflows', 30_000);
  const qc = useQueryClient();
  const { can } = useSession();
  const [retry, setRetry] = useState<any | null>(null);
  return (
    <>
      <PageHeader eyebrow="Platform" title="Workflows" description="The marketplace's background jobs: emails, reminders, lifecycle, payouts. Retry is limited to failed jobs of kinds that are safe to repeat." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="space-y-4">
          {q.data.worker.note ? <Note tone="warn">{q.data.worker.note}</Note> : <Note>Worker healthy · last job completed {ago(q.data.worker.lastActivity)}.</Note>}
          <Card title="By workflow"><DataTable rows={q.data.workflows.map((w: any) => ({ ...w, description: q.data.descriptions[w.kind] ?? '' }))} columns={['kind', 'description', 'pending', 'running', 'failed', 'done_24h', 'avg_seconds', 'retries_7d', 'last_success', 'next_run']} /></Card>
          <Card title="Failures"><DataTable rows={q.data.failures} columns={['id', 'kind', 'template', 'attempts', 'last_error', 'updated_at']} empty="No failed jobs."
            render={{ id: (r) => can('system.operate') ? <Button size="sm" onClick={() => setRetry(r)}>Retry #{r.id}</Button> : <span>#{r.id}</span> }} /></Card>
        </div>
      )}
      {retry && <ReasonDialog open onClose={() => setRetry(null)} title={`Retry ${retry.kind} job #${retry.id}`} description="The job is re-queued and the marketplace worker runs it again. Jobs are idempotent, so a retry won't duplicate completed effects."
        onConfirm={async (reason) => { await post(`/system/workflows/${retry.id}/retry`, { reason }); await qc.invalidateQueries({ queryKey: ['system', 'workflows'] }); }} />}
    </>
  );
}

export function Errors() {
  const q = useSys('errors');
  return (
    <>
      <PageHeader eyebrow="Platform" title="Errors" description="Failures recorded in the database (jobs, emails, webhooks), plus application errors from Sentry when connected." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="space-y-4">
          <Card title="Platform failures (7 days)"><DataTable rows={q.data.local} empty="None." /></Card>
          <Card title="Most recent"><DataTable rows={q.data.recent} empty="None." /></Card>
          <Card title="Sentry">{q.data.status !== 'configured' ? <NotConfigured name="Sentry" requirements="SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECTS">Frontend and API exceptions appear here once the Sentry SDK is added to each app.</NotConfigured> : <DataTable rows={q.data.sentry} empty="No unresolved issues." />}</Card>
        </div>
      )}
    </>
  );
}

export function Deployments() {
  const q = useSys('deployments');
  return (
    <>
      <PageHeader eyebrow="Platform" title="Deployments" description="Recent commits, workflow runs and deployments from GitHub. Read-only." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : q.data.status !== 'configured' ? <NotConfigured name="GitHub" requirements="GITHUB_TOKEN (fine-grained, read-only), GITHUB_REPOS" /> : (
        <div className="space-y-4">{q.data.repos.map((r: any) => (
          <Card key={r.repo} title={r.repo} subtitle={r.error ?? (r.defaultBranch ? `Default branch: ${r.defaultBranch}` : undefined)}>
            <div className="grid gap-4 lg:grid-cols-3">
              <div><p className="text-xs font-medium text-muted mb-2">Deployments</p><DataTable rows={r.deployments} empty="None." /></div>
              <div><p className="text-xs font-medium text-muted mb-2">Workflow runs</p><DataTable rows={r.runs} empty="None." /></div>
              <div><p className="text-xs font-medium text-muted mb-2">Recent commits</p><DataTable rows={r.commits} empty="None." /></div>
            </div>
          </Card>))}</div>
      )}
    </>
  );
}

export function DatabasePage() {
  const q = useSys('database');
  return (
    <>
      <PageHeader eyebrow="Platform" title="Database" description="PostgreSQL health from its own statistics views. Read-only: there is no SQL console." />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (() => {
        const d = q.data;
        return (
          <div className="space-y-4">
            <Card><div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-5">
              <Stat label="Size" value={bytes(d.size.bytes)} /><Stat label="Round-trip latency" value={`${d.latencyMs} ms`} /><Stat label="Connections" value={`${d.connections.total} / ${d.connections.max}`} tone={d.connections.total / d.connections.max > 0.8 ? 'warn' : undefined} /><Stat label="Active" value={num(d.connections.active)} />
              <Stat label="Idle in transaction" value={num(d.connections.idle_in_tx)} tone={d.connections.idle_in_tx > 0 ? 'warn' : undefined} /><Stat label="Cache hit ratio" value={pct(d.stats.cacheHitRatio, 2)} tone={d.stats.cacheHitRatio != null && d.stats.cacheHitRatio < 95 ? 'warn' : undefined} /><Stat label="Deadlocks" value={num(d.stats.deadlocks)} /><Stat label="Rollbacks" value={num(d.stats.rollbacks)} />
            </div></Card>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Tables (largest first)"><DataTable rows={d.tables} render={{ bytes: (r) => <span className="num">{bytes(r.bytes)}</span> }} maxHeight={480} /></Card>
              <div className="space-y-4">
                <Card title="Slow queries">{d.slowQueries ? <DataTable rows={d.slowQueries} render={{ query: (r) => <code className="text-[11px] line-clamp-2">{r.query}</code> }} /> : <Note>{d.slowQueriesNote}</Note>}</Card>
                <Card title="Connections by application"><DataTable rows={d.activity} /></Card>
                <Card title="Migrations"><DataTable rows={[...d.migrations.controlCenter.map((m: any) => ({ source: 'Control Center', name: m.name, applied_at: m.appliedAt, state: m.appliedAt ? 'applied' : 'pending' })), ...d.migrations.marketplace.map((m: any) => ({ source: 'Marketplace', name: m.name, applied_at: m.appliedAt, state: 'applied' }))]} render={{ state: (r) => <Status value={r.state} /> }} maxHeight={300} empty="—" /></Card>
                <Card title="Settings"><DataTable rows={d.settings} /></Card>
              </div>
            </div>
            <p className="text-[11px] text-faint">{d.size.version}</p>
          </div>
        );
      })()}
    </>
  );
}

export function Backups() {
  const q = useSys('backups');
  const { can } = useSession();
  const qc = useQueryClient();
  const [policy, setPolicy] = useState(false);
  const [verify, setVerify] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['system', 'backups'] });
  return (
    <>
      <PageHeader eyebrow="Platform" title="Backups" description="Backups belong to the database provider. This page documents the policy and records restore tests; it never exposes backup files and has no restore button."
        actions={can('settings.manage') && <><Button onClick={() => setPolicy(true)}>Document policy</Button><Button variant="primary" onClick={() => setVerify(true)}>Record restore test</Button></>} />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Policy" action={<Status value={q.data.status} />}>{q.data.policy ? <KV items={[['Provider', q.data.policy.provider], ['Frequency', q.data.policy.frequency], ['Retention', `${q.data.policy.retentionDays} days`], ['Point-in-time recovery', q.data.policy.pointInTimeRecovery ? 'Yes' : 'No'], ['Notes', q.data.policy.notes]]} /> : <NotConfigured name="Backup provider">{q.data.provider}</NotConfigured>}</Card>
          <Card title="Last verified restore">{q.data.lastVerified ? <KV items={[['When', dateTime(q.data.lastVerified.created_at)], ['By', q.data.lastVerified.admin_email], ['Recovery point', q.data.lastVerified.after?.recoveryPoint], ['Restored to', q.data.lastVerified.after?.restoredTo], ['Notes', q.data.lastVerified.after?.notes]]} /> : <Note tone="warn">No restore test recorded. A backup that has never been restored is not proven — see docs/backups.md for the procedure.</Note>}</Card>
        </div>
      )}
      {policy && <FormDialog open onClose={() => setPolicy(false)} title="Backup policy" initial={{ retentionDays: '7', pointInTimeRecovery: true, notes: '', ...(q.data?.policy ?? {}) }}
        fields={[{ key: 'provider', label: 'Provider', required: true }, { key: 'frequency', label: 'Frequency', required: true, placeholder: 'Daily + WAL' }, { key: 'retentionDays', label: 'Retention (days)', type: 'number', required: true }, { key: 'pointInTimeRecovery', label: 'Point-in-time recovery', type: 'bool' }, { key: 'notes', label: 'Notes', type: 'textarea' }, { key: 'reason', label: 'Reason for change', required: true }]}
        onSubmit={async ({ reason, ...value }) => { await api('/settings/backups.policy', { method: 'PUT', body: { value: { notes: '', ...value }, reason } }); await refresh(); }} />}
      {verify && <FormDialog open onClose={() => setVerify(false)} title="Record a restore test" initial={{ restoredTo: 'staging' }}
        fields={[{ key: 'recoveryPoint', label: 'Recovery point restored', required: true, placeholder: '2026-12-01 03:00 UTC' }, { key: 'restoredTo', label: 'Restored into', type: 'select', required: true, options: ['staging', 'scratch'] }, { key: 'notes', label: 'Result / notes', type: 'textarea' }]}
        onSubmit={async (v) => { await post('/system/backups/verified', v); await refresh(); }} />}
    </>
  );
}
