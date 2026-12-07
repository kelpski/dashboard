import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, UserPlus } from 'lucide-react';
import { ROLES, ROLE_LABELS, canManageRole, type Role } from '@roomsir-cc/shared';
import { api, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ago, dateTime } from '@/lib/format';
import { DataTable } from '@/components/DataTable';
import { FormDialog } from '@/components/FormDialog';
import { Badge, Button, Card, Dialog, ErrorState, Field, Loading, Note, PageHeader, ReasonDialog, Select, Status, Tabs } from '@/components/ui';

function LinkDialog({ link, onClose }: { link: { url: string; hours: number; title: string } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!link) return null;
  return (
    <Dialog open onClose={onClose} title={link.title}>
      <p className="text-sm text-muted">This link is shown only once and expires in {link.hours} hours. Send it through a trusted channel — anyone holding it can set the password for this account.</p>
      <div className="mt-3 flex gap-2"><code className="flex-1 break-all rounded-lg bg-raised p-2 text-xs">{link.url}</code>
        <Button icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={async () => { await navigator.clipboard.writeText(link.url); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</Button></div>
    </Dialog>
  );
}

function MemberActions({ m, onDone, onLink }: { m: any; onDone: () => void; onLink: (l: { url: string; hours: number; title: string }) => void }) {
  const { session } = useSession();
  const me = session!.admin!;
  const [open, setOpen] = useState<null | 'role' | 'suspend' | 'activate' | 'revoke' | 'reset'>(null);
  const [role, setRole] = useState<Role>(m.role);
  if (m.id === me.id || !canManageRole(me.role, m.role)) return <span className="text-faint text-xs">{m.id === me.id ? 'You' : '—'}</span>;
  return (
    <div className="flex items-center gap-1">
      <Select aria-label={`Action for ${m.full_name}`} value="" onChange={(e) => setOpen(e.target.value as any)} className="!h-8 !py-0 text-xs w-auto">
        <option value="">Actions…</option>
        <option value="role">Change role</option>
        {m.status === 'active' ? <option value="suspend">Suspend</option> : m.status === 'suspended' ? <option value="activate">Reactivate</option> : null}
        <option value="revoke">Sign out everywhere</option>
        <option value="reset">{m.status === 'invited' ? 'New invite link' : 'Password reset link'}</option>
      </Select>
      <ReasonDialog open={open === 'role'} onClose={() => setOpen(null)} title={`Change role · ${m.full_name}`} description="Their sessions are signed out so the new permissions apply immediately." requireReason={false}
        onConfirm={async () => { await post(`/team/${m.id}/role`, { role }); onDone(); }}>
        <Field label="Role">{(id) => <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.filter((r) => canManageRole(me.role, r)).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select>}</Field>
      </ReasonDialog>
      <ReasonDialog open={open === 'suspend' || open === 'activate'} onClose={() => setOpen(null)} danger={open === 'suspend'} title={`${open === 'suspend' ? 'Suspend' : 'Reactivate'} ${m.full_name}`}
        description={open === 'suspend' ? 'They are signed out immediately and cannot sign in until reactivated.' : undefined}
        onConfirm={async (reason) => { await post(`/team/${m.id}/status`, { status: open === 'suspend' ? 'suspended' : 'active', reason }); onDone(); }} />
      <ReasonDialog open={open === 'revoke'} onClose={() => setOpen(null)} requireReason={false} title={`Sign ${m.full_name} out everywhere`} onConfirm={async () => { await post(`/team/${m.id}/revoke-sessions`); onDone(); }} />
      <ReasonDialog open={open === 'reset'} onClose={() => setOpen(null)} requireReason={false} title={`Issue a link for ${m.full_name}`} description="Creates a single-use link. Any previous unused link stops working."
        onConfirm={async () => { const r = await post(`/team/${m.id}/reset-link`); onLink({ url: r.url, hours: r.expiresInHours, title: 'Share this link' }); onDone(); }} />
    </div>
  );
}

export function Team() {
  const { can, session } = useSession();
  const myRole = session!.admin!.role;
  const qc = useQueryClient();
  const [tab, setTab] = useState<'members' | 'roles' | 'logins'>('members');
  const [invite, setInvite] = useState(false);
  const [link, setLink] = useState<{ url: string; hours: number; title: string } | null>(null);
  const members = useQuery({ queryKey: ['team'], queryFn: () => api('/team') });
  const roles = useQuery({ queryKey: ['team-roles'], queryFn: () => api('/team/roles'), enabled: tab === 'roles' });
  const logins = useQuery({ queryKey: ['team-logins'], queryFn: () => api('/team/logins'), enabled: tab === 'logins' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['team'] });
  return (
    <>
      <PageHeader eyebrow="Governance" title="Team & roles" description="Control Center access. There is no public sign-up: members join by invitation, and every account must use two-factor authentication."
        actions={<><Tabs value={tab} onChange={setTab} items={[{ value: 'members', label: 'Members' }, { value: 'roles', label: 'Role permissions' }, { value: 'logins', label: 'Sign-in log' }]} />
          {can('team.manage') && <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setInvite(true)}>Invite</Button>}</>} />
      {tab === 'members' && (members.isLoading ? <Loading /> : members.isError ? <ErrorState error={members.error} /> : (
        <Card pad={false}><DataTable rows={members.data.members} columns={['full_name', 'email', 'role', 'status', 'mfa', 'sessions', 'last_login_at', 'invited_by', 'actions']}
          labels={{ full_name: 'Name', mfa: '2FA', last_login_at: 'Last sign-in', actions: '' }}
          render={{
            role: (r) => <Badge>{ROLE_LABELS[r.role as Role] ?? r.role}</Badge>,
            status: (r) => <span className="flex items-center gap-1"><Status value={r.status} />{r.locked_until && new Date(r.locked_until) > new Date() && <Badge tone="warn">Locked</Badge>}</span>,
            mfa: (r) => r.mfa ? <Badge tone="ok">On</Badge> : <Badge tone="warn">Not set</Badge>,
            last_login_at: (r) => r.last_login_at ? <span title={dateTime(r.last_login_at)}>{ago(r.last_login_at)}</span> : '—',
            actions: (r) => can('team.manage') ? <MemberActions m={r} onDone={refresh} onLink={setLink} /> : null,
          }} /></Card>
      ))}
      {tab === 'roles' && (roles.isLoading ? <Loading /> : roles.isError ? <ErrorState error={roles.error} /> : (
        <Card pad={false} title="What each role can do">
          <div className="overflow-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-line"><th className="text-left p-2 font-medium text-muted sticky left-0 bg-surface">Permission</th>{roles.data.roles.map((r: any) => <th key={r.key} className="p-2 font-medium text-muted whitespace-nowrap">{r.label}</th>)}</tr></thead>
              <tbody>{roles.data.permissions.map((p: any) => (
                <tr key={p.key} className="border-b border-line/60">
                  <td className="p-2 sticky left-0 bg-surface"><span className="font-medium">{p.label}</span><span className="block text-faint font-mono text-[10px]">{p.key}</span></td>
                  {roles.data.roles.map((r: any) => <td key={r.key} className="p-2 text-center">{r.permissions.includes(p.key) ? <Check className="h-3.5 w-3.5 inline text-ok" aria-label="Allowed" /> : <span className="text-faint" aria-label="Not allowed">·</span>}</td>)}
                </tr>))}</tbody>
            </table>
          </div>
        </Card>
      ))}
      {tab === 'logins' && (logins.isLoading ? <Loading /> : logins.isError ? <ErrorState error={logins.error} /> : <Card pad={false}><DataTable rows={logins.data.logins} render={{ outcome: (r) => <Status value={r.outcome} />, user_agent: (r) => <span className="text-xs text-faint line-clamp-1 max-w-xs">{r.user_agent}</span> }} /></Card>)}
      <Note>Roles are hierarchical: you can only grant or change roles below your own (owners can manage everyone). The last active owner cannot be demoted or suspended.</Note>
      {invite && <FormDialog open onClose={() => setInvite(false)} title="Invite a team member" submitLabel="Create invitation"
        fields={[{ key: 'fullName', label: 'Full name', required: true }, { key: 'email', label: 'Work email', type: 'email', required: true }, { key: 'role', label: 'Role', type: 'select', required: true, options: ROLES.filter((r) => canManageRole(myRole, r)).map((r) => ({ value: r, label: ROLE_LABELS[r] })) }]}
        initial={{ role: 'analyst' }}
        onSubmit={async (v) => { const r = await post('/team/invite', v); setLink({ url: r.inviteUrl, hours: r.expiresInHours, title: `Invitation for ${v.email}` }); await refresh(); }} />}
      <LinkDialog link={link} onClose={() => setLink(null)} />
    </>
  );
}
