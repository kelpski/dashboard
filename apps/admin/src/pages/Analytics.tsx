import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useRange } from '@/lib/range';
import { ago, date, humanize, money, num, pct } from '@/lib/format';
import { BarList, CohortGrid, Columns, Funnel, TrendChart } from '@/components/charts';
import { DataTable } from '@/components/DataTable';
import { RangePicker } from '@/components/Layout';
import { Card, ErrorState, Loading, Note, NotConfigured, PageHeader, Select, Stat, Tabs } from '@/components/ui';

function useA(path: string, extra = '') {
  const r = useRange();
  return useQuery({ queryKey: ['analytics', path, r.query, extra], queryFn: () => api(`/analytics/${path}?${r.query}${extra}`) });
}
function Page({ title, description, q, children, actions }: { title: string; description: ReactNode; q: { isLoading: boolean; isError: boolean; error: unknown; data?: any }; children: (d: any) => ReactNode; actions?: ReactNode }) {
  return (
    <>
      <PageHeader eyebrow="Analytics" title={title} description={description} actions={<>{actions}<RangePicker /></>} />
      {q.isLoading ? <Loading rows={8} /> : q.isError ? <ErrorState error={q.error} /> : children(q.data)}
    </>
  );
}
const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: number }) => <div className={`grid gap-4 ${cols === 3 ? 'lg:grid-cols-3' : cols === 4 ? 'md:grid-cols-2 xl:grid-cols-4' : 'lg:grid-cols-2'}`}>{children}</div>;
const Stats = ({ children }: { children: ReactNode }) => <Card><div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-5">{children}</div></Card>;

function Freshness({ f, platform }: { f: any; platform: string }) {
  if (!f) return null;
  if (!f.ever_received) return <NotConfigured name={`First-party analytics on ${platform}`} requirements="packages/analytics tracker + CC_COLLECT_ORIGINS">The tracker hasn't sent any events yet. Visitor metrics stay empty until it is installed on the site — see docs/integrations.md.</NotConfigured>;
  return <Note>{num(f.events)} consented events in this period · last received {ago(f.last_received)}. Visitors who decline analytics, and visits blocked by GPC/Do-Not-Track, are not counted.</Note>;
}

export function Website() {
  const q = useA('website');
  return (
    <Page title="Website · roomsir.com" description="Traffic, sources and engagement on the marketing site, from Roomsir's own consented event collection (and GA4 when connected)." q={q}>
      {(d) => (
        <div className="space-y-4">
          <Freshness f={d.freshness} platform="roomsir.com" />
          <Stats>
            <Stat label="Visitors" value={num(d.summary?.visitors)} /><Stat label="New visitors" value={num(d.summary?.new_visitors)} />
            <Stat label="Sessions" value={num(d.summary?.sessions)} /><Stat label="Page views" value={num(d.summary?.pageviews)} />
            <Stat label="Pages / session" value={d.summary?.pages_per_session ?? '—'} /><Stat label="Avg. engagement" value={d.summary?.avg_engagement_s != null ? `${d.summary.avg_engagement_s}s` : '—'} />
            <Stat label="Engagement rate" value={pct(d.summary?.engagement_rate)} hint="Engaged, >1 page or >10 s" /><Stat label="Bounce rate" value={pct(d.summary?.bounce_rate)} />
          </Stats>
          <Card title="Visitors over time"><TrendChart data={d.trend} label="Visitors" /></Card>
          <Grid>
            <Card title="Traffic sources" subtitle="UTM source / medium, else referrer. Moving between Roomsir domains is never a referral."><BarList rows={d.sources} label={(r) => <>{r.source} <span className="text-faint">/ {r.medium}</span></>} value="sessions" /></Card>
            <Card title="Referrers"><BarList rows={d.referrers} label="host" value="sessions" /></Card>
            <Card title="Landing pages"><BarList rows={d.landing} label="page" value="sessions" /></Card>
            <Card title="Exit pages"><BarList rows={d.exits} label="page" value="sessions" /></Card>
          </Grid>
          <Grid cols={4}>
            <Card title="Devices"><BarList rows={d.devices} label={(r) => humanize(r.device)} value="visitors" /></Card>
            <Card title="Operating systems"><BarList rows={d.os} label="os" value="visitors" /></Card>
            <Card title="Browsers"><BarList rows={d.browsers} label="browser" value="visitors" /></Card>
            <Card title="Countries"><BarList rows={d.countries} label="country" value="visitors" /></Card>
          </Grid>
          <Grid>
            <Card title="Pages"><DataTable rows={d.pages} /></Card>
            <Card title="Core Web Vitals (p75)" subtitle="Real-user measurements from consented visitors. Lower is better.">
              {d.vitals?.length ? <DataTable rows={d.vitals} render={{ p75: (r) => <span className="num">{r.metric === 'CLS' ? Number(r.p75).toFixed(3) : `${Math.round(r.p75)} ms`}</span> }} /> : <p className="text-xs text-faint py-6 text-center">No web-vitals events yet.</p>}
            </Card>
          </Grid>
          <Card title="Google Analytics 4" subtitle="Shown side by side, never merged with first-party numbers — the two count differently.">
            {d.ga4Status !== 'configured' ? <NotConfigured name="Google Analytics 4" requirements="GOOGLE_SERVICE_ACCOUNT_JSON_B64, GA4_PROPERTY_ID" /> : d.ga4?.error ? <ErrorState error={{ message: d.ga4.error }} /> : (
              <div className="space-y-3"><div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-4">{Object.entries(d.ga4?.totals ?? {}).map(([k, v]) => <Stat key={k} label={humanize(k)} value={/Rate/.test(k) ? pct(v as number) : num(v as number)} />)}</div><Note>{d.ga4?.note}</Note></div>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}

export function Sections() {
  const q = useA('website/sections');
  return (
    <Page title="Sections & scroll" description="How far visitors get through the scroll-driven homepage, which chapters and CTAs they reach, and where they leave." q={q}>
      {(d) => (
        <div className="space-y-4">
          <Stats><Stat label="Sessions" value={num(d.sessions)} /><Stat label="Journey scrubber uses" value={num(d.scrubber?.uses)} /><Stat label="Sessions using scrubber" value={num(d.scrubber?.sessions)} /></Stats>
          <Grid>
            <Card title="Scroll depth reached" subtitle="Sessions reaching each depth (%)."><Columns rows={d.depth} x="depth" y="sessions" xFormat={(v) => `${v}%`} /></Card>
            <Card title="Section views" subtitle="Sessions that viewed the section; average time on it."><BarList rows={d.sections} label="section" value="sessions" secondary={(r) => (r.avg_seconds != null ? `${r.avg_seconds}s` : '')} /></Card>
            <Card title="Animation chapters completed"><BarList rows={d.chapters} label="chapter" value="sessions" /></Card>
            <Card title="Last section seen (exits)"><BarList rows={d.exits} label="section" value="sessions" /></Card>
            <Card title="CTA clicks" subtitle="By CTA, section and device."><DataTable rows={d.ctas} /></Card>
            <Card title="FAQ questions opened"><BarList rows={d.faqs} label="question" value="opens" /></Card>
          </Grid>
        </div>
      )}
    </Page>
  );
}

export function Conversions() {
  const q = useA('website/conversions');
  return (
    <Page title="Website conversions" description="Goal completions on roomsir.com: marketplace redirects, app-download clicks, partnership and contact forms." q={q}>
      {(d) => (<div className="space-y-4"><Card title="Conversions by goal and device" subtitle="Rate = converting sessions ÷ all sessions on that device."><DataTable rows={d.conversions} labels={{ name: 'Goal', rate: 'Rate (%)' }} /></Card><Note>{d.note}</Note></div>)}
    </Page>
  );
}

export function Seo() {
  const q = useA('seo');
  return (
    <Page title="Search (SEO)" description="Organic search performance from Google Search Console." q={q}>
      {(d) => d.status !== 'configured' ? <NotConfigured name="Google Search Console" requirements="GOOGLE_SERVICE_ACCOUNT_JSON_B64, SEARCH_CONSOLE_SITE">Add the service account as a restricted user on the property.</NotConfigured> : d.data?.error ? <ErrorState error={{ message: d.data.error }} /> : (
        <div className="space-y-4">
          <Stats>{Object.entries(d.data?.totals ?? {}).filter(([k]) => k !== 'keys').map(([k, v]) => <Stat key={k} label={humanize(k)} value={k === 'ctr' ? pct(Number(v) * 100, 2) : k === 'position' ? Number(v).toFixed(1) : num(v as number)} />)}</Stats>
          <Grid>
            <Card title="Top queries"><DataTable rows={d.data?.queries} /></Card>
            <Card title="Top pages"><DataTable rows={d.data?.pages} /></Card>
            <Card title="Countries"><DataTable rows={d.data?.countries} /></Card>
            <Card title="Devices"><DataTable rows={d.data?.devices} /></Card>
          </Grid>
          <Card title="Sitemaps"><DataTable rows={d.data?.sitemaps} /></Card>
          <Note>{d.data?.note}</Note>
        </div>
      )}
    </Page>
  );
}

export function Marketplace() {
  const q = useA('marketplace');
  return (
    <Page title="Marketplace" description="Usage of app.roomsir.com. Behaviour from analytics events; orders from the database (authoritative)." q={q}>
      {(d) => (
        <div className="space-y-4">
          <Stats>
            <Stat label="Active (period)" value={num(d.actives?.au)} /><Stat label="Active, last 7 days" value={num(d.actives?.wau)} /><Stat label="Active, last day" value={num(d.actives?.dau)} /><Stat label="Guests" value={num(d.actives?.guests)} />
            <Stat label="Registrations" value={num(d.orders?.registrations)} /><Stat label="Checkouts" value={num(d.orders?.created)} /><Stat label="Paid orders" value={num(d.orders?.paid)} /><Stat label="Avg. order (excl. deposit)" value={money(d.orders?.avg_value)} />
            <Stat label="Abandoned checkouts" value={num(d.orders?.abandoned)} tone={d.orders?.abandoned ? 'warn' : undefined} /><Stat label="Failed payments" value={num(d.orders?.failed)} tone={d.orders?.failed ? 'bad' : undefined} /><Stat label="Avg. rental length" value={d.orders?.avg_days != null ? `${d.orders.avg_days} days` : '—'} /><Stat label="Extensions" value={num(d.orders?.extensions)} />
          </Stats>
          <Grid>
            <Card title="Active people over time"><TrendChart data={d.trend} label="Active people" /></Card>
            <Card title="Paid orders over time"><TrendChart data={d.orderTrend} label="Paid orders" /></Card>
            <Card title="Bookings by category"><BarList rows={d.categories} label="name" value="revenue" fmt="money" secondary={(r) => `${r.bookings} bookings`} /></Card>
            <Card title="Bookings by destination"><BarList rows={d.destinations} label={(r) => `${r.name} (${r.country})`} value="gbv" fmt="money" secondary={(r) => `${r.bookings} bookings`} /></Card>
          </Grid>
          <Card title="Events" subtitle={`Sources: ${d.sources.join(' · ')}`}><DataTable rows={d.events} labels={{ n: 'Events', people: 'People' }} render={{ name: (r) => humanize(r.name) }} /></Card>
        </div>
      )}
    </Page>
  );
}

export function Products() {
  const q = useA('products');
  const nav = useNavigate();
  return (
    <Page title="Product performance" description="Views, conversion, utilisation and revenue per product. Views need consented tracking; bookings and revenue come from orders." q={q}>
      {(d) => <Card title={`${d.products.length} active or paused products`}><DataTable rows={d.products} onRow={(r) => nav(`/products/${r.id}`)} maxHeight={720} /></Card>}
    </Page>
  );
}

export function Demand() {
  const q = useA('demand');
  return (
    <Page title="Demand" description="What people search for, what they can't find, and when they rent — to guide vendor recruitment and inventory." q={q}>
      {(d) => (
        <Grid>
          <Card title="Top searches"><BarList rows={d.top} label="query" value="searches" secondary={(r) => `avg ${r.avg_results} results`} /></Card>
          <Card title="Searches with no results" subtitle="Unmet demand: products or areas to source."><BarList rows={d.zero} label="query" value="searches" /></Card>
          <Card title="Searches by destination"><BarList rows={d.destinations} label="destination" value="searches" secondary={(r) => (r.zero_results ? `${r.zero_results} empty` : '')} /></Card>
          <Card title="Released inventory holds" subtitle="Checkouts that held stock but were never paid."><BarList rows={d.releasedHolds} label="name" value="expired_holds" /></Card>
          <Card title="Rental start month" subtitle="Items booked in this period, by when the rental starts."><Columns rows={d.rentalMonths} x="month" y="items" /></Card>
          <Card title="Rental start weekday"><Columns rows={d.weekdays} x="weekday" y="items" xFormat={(v) => ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][v]} /></Card>
        </Grid>
      )}
    </Page>
  );
}

export function Retention() {
  const q = useA('retention');
  return (
    <Page title="Retention" description="Repeat customers and monthly cohorts, from real order history only. Not affected by the date range." q={q}>
      {(d) => (
        <div className="space-y-4">
          {d.sampleWarning && <Note tone="warn">{d.sampleWarning}</Note>}
          <Stats>
            <Stat label="Paying customers" value={num(d.summary?.customers)} /><Stat label="One-time" value={num(d.summary?.one_time)} /><Stat label="Repeat" value={num(d.summary?.repeat)} /><Stat label="Repeat rate" value={pct(d.summary?.repeat_rate)} />
            <Stat label="Avg. spend per customer" value={money(d.summary?.avg_value_per_customer)} hint="Historical, not predicted" /><Stat label="Avg. days between orders" value={d.gaps?.avg_days ?? '—'} /><Stat label="Median days between" value={d.gaps?.median_days != null ? Number(d.gaps.median_days).toFixed(1) : '—'} /><Stat label="Repeat-order samples" value={num(d.gaps?.samples)} />
          </Stats>
          <Card title="Monthly cohorts" subtitle="Share of each first-order cohort that ordered again N months later."><CohortGrid cohorts={d.cohorts} /></Card>
          <Card title="Repeat customers by first destination"><DataTable rows={d.byDestination} /></Card>
          <Note>{d.clvNote}</Note>
        </div>
      )}
    </Page>
  );
}

export function Journey() {
  const [device, setDevice] = useState('');
  const [source, setSource] = useState('');
  const q = useA('journey', `${device ? `&device=${device}` : ''}${source ? `&source=${encodeURIComponent(source)}` : ''}`);
  return (
    <Page title="Customer journey" description="From the first visit on roomsir.com to a repeat booking — across both domains, one funnel." q={q}
      actions={<>
        <Select value={device} onChange={(e) => setDevice(e.target.value)} aria-label="Device"><option value="">All devices</option><option value="desktop">Desktop</option><option value="mobile">Mobile</option><option value="tablet">Tablet</option></Select>
        <Select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">All sources</option>{(q.data?.bySource ?? []).map((s: any) => <option key={s.source} value={s.source}>{s.source}</option>)}</Select>
      </>}>
      {(d) => (
        <div className="space-y-4">
          <Card title="Journey funnel" subtitle={<span className="inline-flex gap-3"><span><span className="inline-block h-2 w-3 rounded-sm bg-[var(--c1)] mr-1" />Visitors (consented analytics)</span><span><span className="inline-block h-2 w-3 rounded-sm bg-[var(--c3)] mr-1" />Customers (orders database)</span></span>}>
            <Funnel stages={d.stages} />
          </Card>
          <Note tone="warn">{d.caveat}</Note>
          <Grid cols={3}>
            <Card title="Timing"><div className="space-y-3"><Stat label="Checkout → payment" value={d.timing?.checkout_to_payment_min != null ? `${d.timing.checkout_to_payment_min} min` : '—'} /><Stat label="Payment → delivery" value={d.timing?.payment_to_delivery_h != null ? `${d.timing.payment_to_delivery_h} h` : '—'} /></div></Card>
            <Card title="By source" subtitle="Visitors → clicked through to the marketplace"><DataTable rows={d.bySource} /></Card>
            <Card title="By device"><DataTable rows={d.byDevice} /></Card>
          </Grid>
        </div>
      )}
    </Page>
  );
}

export function Geo() {
  const q = useA('geo');
  return (
    <Page title="Geography" description="Where visitors come from and where rentals are delivered." q={q}>
      {(d) => (
        <div className="space-y-4">
          <Grid>
            <Card title="Bookings by city"><BarList rows={d.bookings} label={(r) => `${r.city}, ${r.country}`} value="gbv" fmt="money" secondary={(r) => `${r.bookings} bookings`} /></Card>
            <Card title="Visitors by country and platform"><DataTable rows={d.visitors} maxHeight={420} /></Card>
          </Grid>
          <Card title="Accommodations receiving deliveries"><DataTable rows={d.hotels} /></Card>
          <Note>{d.precision}</Note>
        </div>
      )}
    </Page>
  );
}

export function Campaigns() {
  const q = useA('campaigns');
  return (
    <Page title="Campaign performance" description="Spend, traffic and attributed bookings per campaign. Set campaigns up and enter spend under Marketing → Campaign setup." q={q}
      actions={<Link to="/marketing/campaigns" className="text-sm text-accent hover:underline">Campaign setup</Link>}>
      {(d) => (
        <div className="space-y-4">
          <Card title="Campaigns">
            <DataTable rows={d.campaigns} columns={['name', 'channel', 'status', 'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'visitors', 'registrations', 'bookings', 'cac', 'attributed_gbv', 'attributed_revenue', 'roas_revenue', 'profit']}
              render={{ roas_revenue: (r) => <span className="num">{r.roas_revenue == null ? '—' : `${r.roas_revenue.toFixed(2)}×`}</span>, ctr: (r) => <span className="num">{pct(r.ctr, 2)}</span> }}
              labels={{ roas_revenue: 'ROAS (revenue)', cac: 'CAC', cpc: 'CPC', ctr: 'CTR', attributed_gbv: 'Attributed GBV', attributed_revenue: 'Attributed revenue' }} empty="No campaigns set up yet." />
          </Card>
          <Card title="Untracked campaign traffic" subtitle="UTM campaigns seen in traffic that aren't set up as campaigns."><DataTable rows={d.untracked} empty="None." /></Card>
          <Note>{d.model}</Note>
        </div>
      )}
    </Page>
  );
}

export function Native() {
  const q = useA('native');
  return (
    <Page title="Native apps" description="iOS and Android readiness. The event schema already accepts app platforms and versions." q={q}>
      {(d) => (
        <div className="space-y-4">
          {d.events === 0 ? <Note>{d.note}</Note> : <Card title="App versions"><DataTable rows={d.versions} /></Card>}
          <Grid><NotConfigured name="App Store Connect" requirements="Available once a Roomsir iOS app is published" /><NotConfigured name="Google Play Console" requirements="Available once a Roomsir Android app is published" /></Grid>
        </div>
      )}
    </Page>
  );
}

export const fmtDate = date;
