# Roomsir Control Center

`admin.roomsir.com` is the internal platform for running Roomsir. It combines administration, database monitoring and business intelligence in one app, on the **same PostgreSQL database** as the marketplace (`roomsir-app`). It also collects consented first-party analytics from `roomsir.com` and the marketplace.

| Path | What it is |
|---|---|
| `server/` | Control Center API: Hono + pg + zod. It adds only `cc_*` tables to the shared database. |
| `apps/admin/` | Admin UI: React, Vite, TypeScript, Tailwind, TanStack Query, React Router, Recharts. |
| `packages/shared/` | Roles, permissions, metric definitions and the analytics event schema. The API and UI both use it. |
| `packages/analytics/` | Consent-first tracker for the public sites. No dependencies and no cookies. |
| `docs/` | Architecture, security, integrations, analytics, deployment, backups and limitations. |

## Live demo (GitHub Pages)

**https://kelpski.github.io/dashboard/** is a self-contained demo: the real Control Center API
runs inside the page on an in-browser PostgreSQL, loaded with fictional sample data (bookings,
payouts, disputes, website analytics, team, finance, CMS). Each visitor gets a private copy in
their browser; **Reset demo** in the top bar restores it. Visitors are signed in as a demo owner
automatically, and two-factor sign-in is skipped in the demo only. No integrations are connected
and nothing leaves the browser.

It is published by `.github/workflows/demo-pages.yml`. Build it locally with
`pnpm --filter @roomsir-cc/admin build:demo` (output in `apps/admin/dist-demo`). The normal
build (`pnpm build`) contains none of the demo code. Details: [docs/deployment.md](docs/deployment.md#github-pages-demo).

## Quick start (local)

You need Node 22+, pnpm 10 and PostgreSQL 15+. The marketplace database must exist and be migrated (`roomsir-app`: `pnpm db:migrate`, and optionally `pnpm db:seed` for demo data).

```bash
pnpm install
```

```bash
cp server/.env.example server/.env
```

Fill in `DATABASE_URL` (the marketplace database) and `CC_ENCRYPTION_KEY`. Generate the key with:

```bash
openssl rand -base64 32
```

```bash
pnpm db:migrate
```

Create the first owner. The command prints a single-use invitation link that is valid for 72 hours:

```bash
pnpm owner:create --email you@roomsir.com --name "Your Name"
```

```bash
pnpm dev
```

`pnpm dev` starts the API on :8790 and the UI on :5174. Open the invitation link, but replace its origin with `http://localhost:5174` if `ADMIN_URL` points elsewhere. Then set a password and enrol two-factor authentication.

For a single production-like process, run `pnpm --filter @roomsir-cc/admin build`, then `pnpm --filter @roomsir-cc/server start`. The API serves the built UI itself, so set `ADMIN_URL` to that origin.

## Tests

```bash
createdb roomsir_cc_test
```

```bash
pnpm test
```

The server tests build a schema from `server/test/fixtures/roomsir-core-001.sql` plus the Control Center migration, then run real HTTP requests through the app. They cover:
- authentication, MFA and TOTP replay
- lockout and sessions
- CSRF and origin checks
- RBAC on every route family
- PII masking and CSV formula escaping
- the append-only audit log
- public collection, including consent, GPC and bots
- security headers
- the analytics client end to end

## Principles

- **No invented numbers.** Every metric comes from the database or a connected provider. If a source is missing, the UI says *Not configured* and names what it needs. Each KPI has a definition (`packages/shared/src/metrics.ts`) that you can read from the ⓘ icon.
- **Money is integer cents** throughout. Euros appear only at display time.
- **Business actions go through the marketplace.** Refunds, payouts and order-status changes are executed by the marketplace's own logic through its admin API (`server/src/services/bridge.ts`), never by writing its tables directly.
- **Everything is audited.** Each change records who made it, when, from which IP, the before and after values, and a reason. The log is append-only, and database triggers block updates, deletes and truncation.

See [`docs/limitations.md`](docs/limitations.md) for what is not built yet.
