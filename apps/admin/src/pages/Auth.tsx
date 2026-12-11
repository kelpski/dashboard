import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Copy, KeyRound, ShieldCheck } from 'lucide-react';
import { api, appUrl, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, Field, Input, Note } from '@/components/ui';

function Shell({ children, title, subtitle }: { children: ReactNode; title: string; subtitle?: ReactNode }) {
  return (
    <div className="min-h-full grid lg:grid-cols-[1fr_1.1fr]">
      <div className="hidden lg:flex flex-col justify-between bg-teal text-ivory p-12 relative overflow-hidden">
        <div className="flex items-center gap-3"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9 rounded-lg ring-1 ring-ivory/20" /><span className="font-display text-xl">Roomsir</span></div>
        <div className="relative z-10">
          <p className="text-[11px] uppercase tracking-[0.22em] text-mint">Control Center</p>
          <h1 className="font-display text-5xl leading-[1.05] mt-3 max-w-md">One place to run the whole marketplace.</h1>
          <p className="text-ivory/70 mt-4 max-w-sm text-sm">Operations, finance, analytics and infrastructure, using the same data as roomsir.com and the marketplace.</p>
        </div>
        <p className="text-xs text-ivory/50 relative z-10">Restricted system. Access is invitation-only and every action is logged.</p>
        <div aria-hidden className="absolute -right-24 -bottom-24 h-96 w-96 rounded-full border border-mint/20" />
        <div aria-hidden className="absolute -right-8 -bottom-8 h-64 w-64 rounded-full border border-mint/30" />
        <div aria-hidden className="absolute right-16 bottom-16 h-32 w-32 rounded-full bg-mint/10" />
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm animate-in">
          <h2 className="font-display text-3xl">{title}</h2>
          {subtitle && <p className="text-sm text-muted mt-1.5">{subtitle}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

export function Login() {
  const { session, refresh } = useSession();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const s = useSubmit();
  const a = session?.admin;
  if (a?.mfaVerified) return <Navigate to={sp.get('next') ?? '/'} replace />;
  if (a && a.mfaEnabled) return <MfaVerify />;
  if (a && !a.mfaEnabled) return <MfaSetup />;
  const submit = (e: FormEvent) => { e.preventDefault(); s.run(async () => { await post('/auth/login', { email, password }); await refresh(); nav(`/login${location.search}`, { replace: true }); }); };
  return (
    <Shell title="Sign in" subtitle="Use your Control Center account. Marketplace accounts don't work here.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Work email">{(id) => <Input id={id} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {s.error && <p role="alert" className="text-sm text-bad">{s.error}</p>}
        <Button variant="primary" className="w-full" loading={s.busy} type="submit">Continue</Button>
        <p className="text-xs text-faint">Forgot your password? Ask an owner for a reset link.</p>
      </form>
    </Shell>
  );
}

function MfaVerify() {
  const { refresh } = useSession();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const s = useSubmit();
  const submit = (e: FormEvent) => { e.preventDefault(); s.run(async () => { await post('/auth/mfa/verify', { code: code.trim() }); await refresh(); }); };
  return (
    <Shell title="Two-factor check" subtitle={recovery ? 'Enter one of your recovery codes. Each works once.' : 'Enter the 6-digit code from your authenticator app.'}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={recovery ? 'Recovery code' : 'Authentication code'}>{(id) => (
          <Input id={id} autoFocus autoComplete="one-time-code" inputMode={recovery ? 'text' : 'numeric'} pattern={recovery ? undefined : '[0-9]{6}'} maxLength={recovery ? 20 : 6}
            className="text-center text-lg tracking-[0.4em] num h-11" value={code} onChange={(e) => setCode(e.target.value)} required />
        )}</Field>
        {s.error && <p role="alert" className="text-sm text-bad">{s.error}</p>}
        <Button variant="primary" className="w-full" loading={s.busy} type="submit" icon={<ShieldCheck className="h-4 w-4" />}>Verify</Button>
        <div className="flex justify-between text-xs">
          <button type="button" className="text-accent hover:underline" onClick={() => { setRecovery(!recovery); setCode(''); }}>{recovery ? 'Use authenticator code' : 'Use a recovery code'}</button>
          <button type="button" className="text-faint hover:text-ink" onClick={async () => { await post('/auth/logout'); location.href = appUrl('/login'); }}>Cancel</button>
        </div>
      </form>
    </Shell>
  );
}

function MfaSetup() {
  const { refresh } = useSession();
  const setup = useQuery({ queryKey: ['mfa-setup'], queryFn: () => post('/auth/mfa/setup'), staleTime: Infinity, retry: false });
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const s = useSubmit();
  useEffect(() => { if (setup.data?.otpauth) QRCode.toDataURL(setup.data.otpauth, { margin: 1, width: 200, color: { dark: '#151B1C', light: '#FFFFFF' } }).then(setQr); }, [setup.data]);
  if (codes) return (
    <Shell title="Save your recovery codes" subtitle="Each code signs you in once if you lose your phone. They won't be shown again.">
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-4 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="flex gap-2 mt-4">
        <Button icon={<Copy className="h-4 w-4" />} onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>Copy</Button>
        <Button variant="primary" className="flex-1" onClick={() => refresh()}>I've stored them safely</Button>
      </div>
    </Shell>
  );
  const submit = (e: FormEvent) => { e.preventDefault(); s.run(async () => { const r = await post('/auth/mfa/enable', { code }); setCodes(r.recoveryCodes); }); };
  return (
    <Shell title="Set up two-factor authentication" subtitle="Required for every Control Center account. Scan the code with an authenticator app (1Password, Google Authenticator, Authy…).">
      {setup.isError ? <p className="text-sm text-bad">{(setup.error as Error).message}</p> : (
        <form onSubmit={submit} className="space-y-4">
          <div className="flex items-center gap-4 rounded-xl border border-line bg-surface p-4">
            {qr ? <img src={qr} alt="QR code for your authenticator app" className="h-36 w-36 rounded-lg" /> : <div className="h-36 w-36 rounded-lg bg-raised animate-pulse" />}
            <div className="min-w-0 text-xs text-muted">
              <p className="flex items-center gap-1 font-medium text-ink"><KeyRound className="h-3.5 w-3.5" />Can't scan?</p>
              <p className="mt-1">Enter this key manually:</p>
              <code className="block mt-1 font-mono text-[11px] break-all text-ink select-all">{setup.data?.secret ?? '…'}</code>
            </div>
          </div>
          <Field label="Code from the app">{(id) => <Input id={id} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" className="text-center text-lg tracking-[0.4em] num h-11" value={code} onChange={(e) => setCode(e.target.value)} required />}</Field>
          {s.error && <p role="alert" className="text-sm text-bad">{s.error}</p>}
          <Button variant="primary" className="w-full" loading={s.busy} type="submit">Turn on two-factor</Button>
        </form>
      )}
    </Shell>
  );
}

export function Accept() {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ['token', token], queryFn: () => api(`/auth/token/${encodeURIComponent(token)}`), retry: false, enabled: token.length > 20 });
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const s = useSubmit();
  useEffect(() => { if (info.data?.fullName) setName(info.data.fullName); }, [info.data]);
  if (!token || info.isError) return <Shell title="Link not valid">This link is invalid, already used or has expired. Ask an owner for a new one.</Shell>;
  if (done) return <Shell title="Password set" subtitle="Sign in to set up two-factor authentication."><Button variant="primary" className="w-full" onClick={async () => { await qc.invalidateQueries(); location.href = appUrl('/login'); }}>Go to sign in</Button></Shell>;
  const reset = info.data?.kind === 'reset_password';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return s.run(async () => { throw new Error('Passwords do not match.'); });
    s.run(async () => { await post('/auth/token/accept', { token, password: pw, fullName: reset ? undefined : name }); setDone(true); });
  };
  return (
    <Shell title={reset ? 'Reset your access' : 'Join the Control Center'} subtitle={info.data ? <>For <b>{info.data.email}</b>.{reset && ' Two-factor authentication will be set up again at sign-in.'}</> : 'Checking link…'}>
      <form onSubmit={submit} className="space-y-4">
        {!reset && <Field label="Full name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />}</Field>}
        <Field label="New password" hint="At least 12 characters. A passphrase works well.">{(id) => <Input id={id} type="password" autoComplete="new-password" minLength={12} required value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
        <Field label="Repeat password">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} />}</Field>
        {s.error && <p role="alert" className="text-sm text-bad">{s.error}</p>}
        <Button variant="primary" className="w-full" loading={s.busy} type="submit" disabled={!info.data}>Set password</Button>
        <Note>Never share this link. It works once.</Note>
      </form>
    </Shell>
  );
}
