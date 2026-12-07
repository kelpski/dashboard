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
