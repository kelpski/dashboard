# Demo data (GitHub Pages)

`snapshot.sql.gz` is a `pg_dump` of a scratch database. Everything in it is fictional:
customers use `example.com` addresses, vendors and staff use `roomsir.test` / `example.com`.
The GitHub Pages demo loads it into an in-browser PostgreSQL (PGlite) on a visitor's first
visit, moves every date forward so the newest activity is "today", and keeps the result in
that browser's IndexedDB. Nothing is sent anywhere.

How the snapshot was made (only needed to regenerate it):

1. Migrate and seed the marketplace (roomsir-app) into an empty database and run its API with
   `PAYMENTS_MODE=dev`.
2. `node generate-bookings.mjs` places sample bookings through the real marketplace API and
   drives them through delivery, return, refunds, reviews and disputes, then moves each order
   back to its intended date.
3. Apply `server/migrations/001_control_center.sql`, then `cc-sample.sql` (team, expenses,
   campaigns, inbox, hotel pipeline, CMS content, settings, health history, audit trail).
4. `node generate-events.cjs` adds synthetic, consented website and marketplace analytics
   events that line up with the bookings.
5. `pg_dump --no-owner --no-privileges <db> | gzip -9 > snapshot.sql.gz`, and set the
   snapshot time (`t0`) in `apps/admin/vite.config.ts`.

Both generator scripts read `DEMO_DATABASE_URL` (and `MARKETPLACE_API` for bookings).
