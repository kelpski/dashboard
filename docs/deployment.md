# Deployment

The API serves the built admin UI itself, so one Node process at `https://admin.roomsir.com` is enough.

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm --filter @roomsir-cc/admin build
```

```bash
pnpm --filter @roomsir-cc/server start
```

`start` applies pending `cc_*` migrations on boot, serves `apps/admin/dist` and starts the 5-minute health monitor.

## Hosting notes

- Any host that runs a long-lived Node 22 process will work: Render, Railway, Fly.io or a VM. Serverless functions are a poor fit because the health monitor runs in-process.
- Put the process behind HTTPS. If a proxy sits in front, make sure the client IP arrives in `x-forwarded-for` (or `x-real-ip`), set by your proxy and not by the client; rate limiting, the allowlist and the audit log all use it.
- Set every variable from `server/.env.example` in the host's secret store. `ADMIN_URL` must exactly match the public origin, or the CSRF origin check rejects requests.
- **DNS:** point `admin.roomsir.com` at the host. Leave the admin domain out of public search: it sends `noindex` and serves a `robots.txt` that disallows everything.

## Database role

The Control Center needs:
- read access to the marketplace's core tables;
- write access to the specific columns listed in [architecture.md](architecture.md);
- full access to `cc_*`.

Create a dedicated role rather than reusing the marketplace's.

## Environments

`CC_ENVIRONMENT` (development, staging or production) is shown as a badge in the UI and scopes feature flags. Events sent with a non-production environment are flagged as internal.

## GitHub Pages demo

The demo at `https://<owner>.github.io/dashboard/` is not a deployment of the Control Center:
it is a static build (`vite build --mode demo`) where the API from `server/src` is bundled into
the page. Parts that need Node or the network are swapped at build time for browser versions in
`apps/admin/src/demo/backend` (PGlite instead of `pg`, pure-JS crypto, a localStorage cookie
jar, no Google/Stripe/GitHub/Sentry). `window.fetch` is patched so `/api/*` calls reach that
in-page API.

- **Data**: `apps/admin/demo/snapshot.sql.gz`, fictional (see `apps/admin/demo/README.md`). On a
  visitor's first visit it is loaded in memory, dates are moved forward to today, and the result
  is stored in IndexedDB (`/pglite/roomsir-cc-demo`). A new snapshot resets old copies.
- **Sign-in**: the demo creates a session for the demo owner with two-factor marked verified.
  This exists only in `src/demo/install.ts`; the real server has no such path.
- **Publishing**: `.github/workflows/demo-pages.yml` builds and deploys on pushes to `main` and
  `claude/control-center`. One-time setup: repository **Settings → Pages → Source: GitHub
  Actions** (the workflow's token cannot switch Pages on by itself). Then re-run the workflow
  (Actions → Demo on GitHub Pages → Run workflow) or push again. Pages on a private repository needs a paid
  GitHub plan; on the free plan the repository must be public.
- **Deep links** work through `404.html` (a copy of `index.html`).

