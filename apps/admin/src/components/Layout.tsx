import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Bell, CalendarDays, ChevronDown, ChevronsLeft, ChevronsRight, LogOut, Monitor, Moon, Search, Sun, UserRound } from 'lucide-react';
import { RANGE_LABELS, RANGE_PRESETS, ROLE_LABELS } from '@roomsir-cc/shared';
import { api, appUrl, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useRange } from '@/lib/range';
import { useTheme } from '@/lib/theme';
import { ALL_NAV, NAV } from '@/nav';
import { Badge, Button, Input, cx } from './ui';

function useAttention(enabled: boolean) {
  return useQuery({ queryKey: ['attention'], queryFn: () => api('/dashboard/attention'), enabled, refetchInterval: 60_000, staleTime: 30_000 });
}

function EnvBadge() {
  const { session } = useSession();
  if (!session) return null;
  const e = session.environment;
  return (
    <div className="flex items-center gap-1.5">
      <Badge tone={e === 'production' ? 'bad' : e === 'staging' ? 'warn' : 'info'} className="uppercase tracking-wider">{e}</Badge>
      {session.stripeMode && <Badge tone={session.stripeMode === 'live' ? 'bad' : 'neutral'}>Stripe {session.stripeMode}</Badge>}
    </div>
  );
}

export function RangePicker() {
  const r = useRange();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(r.from ?? '');
  const [to, setTo] = useState(r.to ?? '');
  return (
    <div className="relative">
      <Button size="sm" icon={<CalendarDays className="h-4 w-4" />} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">
        {r.label} <ChevronDown className="h-3.5 w-3.5 text-faint" />
      </Button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-64 rounded-xl border border-line bg-surface p-2 shadow-pop" onMouseLeave={() => setOpen(false)}>
          <div className="grid grid-cols-2 gap-1">
            {RANGE_PRESETS.map((p) => (
              <button key={p} onClick={() => { r.set(p); setOpen(false); }} className={cx('rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-raised', r.preset === p && 'bg-raised font-semibold')}>{RANGE_LABELS[p]}</button>
            ))}
          </div>
          <div className="mt-2 border-t border-line pt-2 space-y-1.5">
            <p className="text-[11px] text-faint px-1">Custom range (UTC, inclusive)</p>
            <div className="flex gap-1"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 text-xs" aria-label="From" /><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 text-xs" aria-label="To" /></div>
            <Button size="sm" variant="primary" className="w-full" disabled={!from || !to || from > to} onClick={() => { r.set({ from, to }); setOpen(false); }}>Apply</Button>
          </div>
        </div>
      )}
    </div>
  );
}

const ATTENTION_LABELS: Record<string, [string, string]> = {
  vendor_applications: ['Vendor applications to review', '/vendors/applications'], change_requests: ['Vendor change requests', '/vendors'], products_pending: ['Products awaiting review', '/products?f.status=pending_review'],
  reviews_pending: ['Reviews to moderate', '/catalog/reviews?f.status=pending'], awaiting_vendor: ['Rentals awaiting vendor confirmation', '/rentals?f.status=awaiting_vendor_confirmation'], overdue_returns: ['Overdue returns', '/rentals?f.overdue=true'],
  late_legs: ['Late deliveries / collections', '/deliveries'], open_disputes: ['Open disputes', '/operations/disputes'], open_tickets: ['Open support tickets', '/operations/support'], new_inquiries: ['New inquiries', '/inbox'],
  extension_requests: ['Extension requests', '/extensions'], failed_payouts: ['Failed vendor payouts', '/finance/payouts?f.status=failed'], refunds_stuck: ['Pending or failed refunds', '/finance/refunds'],
  failed_jobs: ['Failed workflows', '/system/workflows'], unprocessed_webhooks: ['Unprocessed Stripe webhooks', '/system/integrations'], failed_emails: ['Failed emails', '/marketing/emails?f.status=failed'], privacy_due: ['Privacy requests due within 7 days', '/privacy'],
};
export const attentionItems = (a: Record<string, number> | undefined) => Object.entries(a ?? {}).filter(([k, n]) => n > 0 && ATTENTION_LABELS[k]).map(([k, n]) => ({ key: k, n, label: ATTENTION_LABELS[k][0], href: ATTENTION_LABELS[k][1] }));

function Notifications() {
  const att = useAttention(true);
  const [open, setOpen] = useState(false);
  const items = attentionItems(att.data?.attention);
  const total = items.reduce((s, i) => s + i.n, 0);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="relative grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink" aria-label={`Needs attention: ${total}`} aria-expanded={open}>
        <Bell className="h-4 w-4" />
        {total > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 h-4 px-1 rounded-full bg-bad text-[10px] font-bold text-white grid place-items-center num">{total > 99 ? '99+' : total}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-80 rounded-xl border border-line bg-surface shadow-pop p-2" onMouseLeave={() => setOpen(false)}>
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-faint">Needs attention</p>
          {items.length === 0 ? <p className="px-2 py-4 text-sm text-muted">All clear.</p> : items.map((i) => (
            <Link key={i.key} to={i.href} onClick={() => setOpen(false)} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-[13px] hover:bg-raised"><span>{i.label}</span><Badge tone="warn">{i.n}</Badge></Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Profile() {
  const { session } = useSession();
  const [theme, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const a = session?.admin;
  if (!a) return null;
  const logout = async () => { await post('/auth/logout'); location.href = appUrl('/login'); };
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg pl-1 pr-2 h-8 hover:bg-raised" aria-expanded={open}>
        <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-accent-ink text-[11px] font-bold">{a.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
        <span className="hidden md:block text-[13px] font-medium">{a.fullName.split(' ')[0]}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-64 rounded-xl border border-line bg-surface shadow-pop p-2" onMouseLeave={() => setOpen(false)}>
          <div className="px-2 py-1.5"><p className="text-sm font-medium">{a.fullName}</p><p className="text-xs text-faint truncate">{a.email}</p><Badge className="mt-1.5">{ROLE_LABELS[a.role]}</Badge></div>
          <div className="my-1 border-t border-line" />
          <div className="flex gap-1 px-1 py-1" role="radiogroup" aria-label="Theme">
            {([['light', Sun], ['dark', Moon], ['system', Monitor]] as const).map(([t, I]) => (
              <button key={t} role="radio" aria-checked={theme === t} onClick={() => setTheme(t)} className={cx('flex-1 flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs', theme === t ? 'bg-raised font-semibold' : 'text-muted hover:bg-raised')}><I className="h-3.5 w-3.5" />{t[0].toUpperCase() + t.slice(1)}</button>
            ))}
          </div>
          <Link to="/security" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-raised"><UserRound className="h-4 w-4" />My security</Link>
          <button onClick={logout} className="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-raised text-bad"><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}

function Palette({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const nav = useNavigate();
  const { can } = useSession();
  const [, setTheme] = useTheme();
  const items = ALL_NAV.filter((i) => can(i.perm));
  const go = (p: string) => { setOpen(false); nav(p); };
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-charcoal/40 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] p-4" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <Command label="Command palette" className="w-full max-w-xl rounded-2xl border border-line bg-surface shadow-pop overflow-hidden animate-in" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
        <div className="flex items-center gap-2 border-b border-line px-4"><Search className="h-4 w-4 text-faint" /><Command.Input autoFocus placeholder="Go to a page, or type an order / customer id…" className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" /></div>
        <Command.List className="max-h-[50vh] overflow-y-auto p-2">
          <Command.Empty className="px-3 py-6 text-center text-sm text-faint">No matches.</Command.Empty>
          {NAV.map((g) => {
            const gi = items.filter((i) => i.group === g.label);
            return gi.length ? (
              <Command.Group key={g.label} heading={g.label} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-faint">
                {gi.map((i) => (
                  <Command.Item key={i.path} value={`${i.label} ${i.keywords ?? ''} ${g.label}`} onSelect={() => go(i.path)} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm cursor-pointer data-[selected=true]:bg-raised">
                    <i.icon className="h-4 w-4 text-faint" />{i.label}
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null;
          })}
          <Command.Group heading="Actions" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:text-faint">
            <Command.Item value="theme dark mode" onSelect={() => { setTheme('dark'); setOpen(false); }} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm cursor-pointer data-[selected=true]:bg-raised"><Moon className="h-4 w-4 text-faint" />Switch to dark mode</Command.Item>
            <Command.Item value="theme light mode" onSelect={() => { setTheme('light'); setOpen(false); }} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm cursor-pointer data-[selected=true]:bg-raised"><Sun className="h-4 w-4 text-faint" />Switch to light mode</Command.Item>
          </Command.Group>
        </Command.List>
        <div className="border-t border-line px-4 py-2 text-[11px] text-faint flex gap-4"><span><kbd>↑↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>g</kbd> then <kbd>d</kbd>/<kbd>o</kbd>/<kbd>c</kbd>/<kbd>f</kbd> jump</span><span><kbd>esc</kbd> close</span></div>
      </Command>
    </div>
  );
}

const JUMPS: Record<string, string> = { d: '/', o: '/orders', c: '/customers', v: '/vendors', p: '/products', f: '/finance', a: '/analytics/website', s: '/system', i: '/inbox' };

function Breadcrumbs() {
  const loc = useLocation();
  const item = useMemo(() => [...ALL_NAV].sort((a, b) => b.path.length - a.path.length).find((i) => i.path === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.path)), [loc.pathname]);
  if (!item) return null;
  const detail = loc.pathname !== item.path;
  return (
    <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-[13px] text-faint min-w-0">
      <span>{item.group}</span><span>/</span>
      {detail ? <Link to={item.path} className="hover:text-ink">{item.label}</Link> : <span className="text-ink font-medium">{item.label}</span>}
      {detail && <><span>/</span><span className="text-ink font-medium truncate">Detail</span></>}
    </nav>
  );
}

export function Layout() {
  const { session, can } = useSession();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('cc.sidebar') === '1');
  const [palette, setPalette] = useState(false);
  const [mobile, setMobile] = useState(false);
  const nav = useNavigate();
  const att = useAttention(!!session?.admin?.mfaVerified);
  const pending = useRef<string | null>(null);
  const loc = useLocation();
  useEffect(() => setMobile(false), [loc.pathname]);
  useEffect(() => localStorage.setItem('cc.sidebar', collapsed ? '1' : '0'), [collapsed]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v); return; }
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
      if (e.key === '/') { e.preventDefault(); setPalette(true); return; }
      if (e.key === '[') { setCollapsed((v) => !v); return; }
      if (pending.current === 'g' && JUMPS[e.key]) { nav(JUMPS[e.key]); pending.current = null; return; }
      pending.current = e.key === 'g' ? 'g' : null;
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [nav]);

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-2 focus:bg-surface">Skip to content</a>
      <aside className={cx('fixed inset-y-0 left-0 z-30 flex flex-col bg-teal text-ivory transition-[width,transform] duration-200 lg:static lg:translate-x-0', collapsed ? 'w-[64px]' : 'w-[248px]', mobile ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-14 items-center gap-2.5 px-4 shrink-0">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7 rounded-md ring-1 ring-ivory/20" />
          {!collapsed && <div className="leading-tight"><p className="font-display text-[15px]">Roomsir</p><p className="text-[10px] uppercase tracking-[0.18em] text-mint/80">Control Center</p></div>}
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-4 [scrollbar-color:rgba(145,201,188,.25)_transparent]" aria-label="Main">
          {NAV.map((g) => {
            const items = g.items.filter((i) => can(i.perm));
            if (!items.length) return null;
            return (
              <div key={g.label} className="mt-4 first:mt-1">
                {!collapsed && <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-mint/60">{g.label}</p>}
                {items.map((i) => {
                  const n = i.badge ? att.data?.attention?.[i.badge] : 0;
                  return (
                    <NavLink key={i.path} to={i.path} end={i.path === '/' || ['/vendors', '/hotels', '/finance', '/system', '/settings'].includes(i.path)} title={collapsed ? i.label : undefined}
                      className={({ isActive }) => cx('group flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] transition-colors', isActive ? 'bg-ivory/12 text-ivory font-semibold' : 'text-ivory/70 hover:bg-ivory/6 hover:text-ivory')}>
                      <i.icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="flex-1 truncate">{i.label}</span>}
                      {!collapsed && n ? <span className="rounded-full bg-sand text-teal text-[10px] font-bold px-1.5 num">{n}</span> : null}
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <button onClick={() => setCollapsed(!collapsed)} className="hidden lg:flex items-center gap-2 h-10 px-5 text-xs text-ivory/60 hover:text-ivory border-t border-ivory/10" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" />Collapse <kbd className="ml-auto opacity-60">[</kbd></>}
        </button>
      </aside>
      {mobile && <div className="fixed inset-0 z-20 bg-charcoal/40 lg:hidden" onClick={() => setMobile(false)} />}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-bg/85 backdrop-blur px-4 lg:px-6">
          <button className="lg:hidden text-muted" onClick={() => setMobile(true)} aria-label="Open menu"><ChevronsRight className="h-5 w-5" /></button>
          <Breadcrumbs />
          <button onClick={() => setPalette(true)} className="ml-auto hidden md:flex items-center gap-2 h-8 w-64 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-faint hover:border-accent/40">
            <Search className="h-3.5 w-3.5" /> Search or jump to… <kbd className="ml-auto text-[10px] border border-line rounded px-1">⌘K</kbd>
          </button>
          <div className="flex items-center gap-2 ml-auto md:ml-0">
            <EnvBadge />
            <Notifications />
            <Profile />
          </div>
        </header>
        <main id="main" className="flex-1 overflow-y-auto px-4 py-6 lg:px-8 lg:py-8">
          <div className="mx-auto max-w-[1480px]"><Outlet /></div>
        </main>
      </div>
      <Palette open={palette} setOpen={setPalette} />
    </div>
  );
}
