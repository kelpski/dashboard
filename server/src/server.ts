import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import { env } from './env';
import { app } from './app';
import { migrate } from './migrate';
import { startHealthMonitor } from './services/health';

await migrate();

// In production the built admin UI can be served by the same process (one origin, no CORS).
const dist = new URL('../../apps/admin/dist', import.meta.url).pathname;
if (existsSync(dist)) {
  app.use('/assets/*', serveStatic({ root: dist, onFound: (_p, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }));
  app.get('/:file{[^/]+\\.(svg|txt|ico|png|webmanifest)}', serveStatic({ root: dist, onFound: (_p, c) => c.header('Cache-Control', 'public, max-age=3600') }));
  // SPA fallback for client routes; unknown /api paths keep their JSON 404.
  app.get('*', async (c, next) => (c.req.path.startsWith('/api/') ? next() : serveStatic({ root: dist, rewriteRequestPath: () => '/index.html', onFound: (_p, cc) => cc.header('Cache-Control', 'no-cache') })(c, next)));
}

serve({ fetch: app.fetch, port: env.PORT }, (i) => console.log(`[cc] Control Center API on :${i.port} (${env.CC_ENVIRONMENT})`));
if (env.NODE_ENV !== 'test') startHealthMonitor();
