import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { env } from './env';
import { ApiError, clientIp } from './lib/http';
import { loadAdmin } from './lib/auth';
import { auth } from './routes/auth';
import { dashboard } from './routes/dashboard';
import { analytics } from './routes/analytics';
import { resources } from './routes/resources';
import { manage } from './routes/manage';
import { finance } from './routes/finance';
import { marketing } from './routes/marketing';
import { system } from './routes/system';
import { team } from './routes/team';
import { settings } from './routes/settings';
import { insights, reports } from './routes/insights';
import { publicApi } from './routes/public';

export const app = new Hono();

const common = { strictTransportSecurity: 'max-age=63072000; includeSubDomains; preload', referrerPolicy: 'no-referrer', crossOriginResourcePolicy: false } as const;
// JSON API: nothing may be rendered or framed.
app.use('/api/*', secureHeaders({ ...common, contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
app.use('/health', secureHeaders({ ...common, contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
// Admin SPA: same-origin scripts only, no framing. Inline style attributes are used by charts.
app.use('*', async (c, next) => {
  if (c.req.path.startsWith('/api/') || c.req.path === '/health') return next();
  return secureHeaders({
    ...common,
    permissionsPolicy: { camera: [], microphone: [], geolocation: [], payment: [] },
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"],
      connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"],
    },
  })(c, next);
});

app.get('/health', (c) => c.json({ ok: true }));

// Public endpoints for roomsir.com and the marketplace (own CORS and rate limits).
app.route('/api/public', publicApi);

// Everything else is the private admin API.
const admin = new Hono();
admin.use('*', async (c, next) => {
  // Optional network allowlist (for example an office VPN egress IP).
  if (env.ADMIN_IP_ALLOWLIST.length && !env.ADMIN_IP_ALLOWLIST.some((p) => clientIp(c).startsWith(p))) return c.json({ error: { code: 'ip_blocked', message: 'Access from this network is not allowed.' } }, 403);
  // CSRF: state-changing requests must come from the admin origin and carry the custom header
  // (a cross-site form cannot set it; SameSite=Strict cookies are the second layer).
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin');
    if ((origin && origin !== env.ADMIN_URL) || c.req.header('x-requested-with') !== 'roomsir-cc')
      return c.json({ error: { code: 'csrf', message: 'Request blocked.' } }, 403);
  }
  c.header('Cache-Control', 'no-store');
  await next();
});
admin.use('*', loadAdmin);
admin.route('/auth', auth);
admin.route('/dashboard', dashboard);
admin.route('/analytics', analytics);
admin.route('/resources', resources);
admin.route('/manage', manage);
admin.route('/finance', finance);
admin.route('/marketing', marketing);
admin.route('/system', system);
admin.route('/team', team);
admin.route('/settings', settings);
admin.route('/insights', insights);
admin.route('/reports', reports);
app.route('/api', admin);

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
app.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status as any);
  console.error('[cc]', c.req.method, c.req.path, err);
  return c.json({ error: { code: 'internal', message: 'Something went wrong. The error has been logged.' } }, 500);
});
