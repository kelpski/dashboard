# Architecture

```
roomsir.com ──(consented events)──┐
app.roomsir.com ──(events, forms)─┤
                                  ▼
                    /api/public/*  (CORS: CC_COLLECT_ORIGINS, rate limited)
admin.roomsir.com ─────────────►  Control Center API (server/)  ──► PostgreSQL (shared with roomsir-app)
   (apps/admin SPA, same origin)       │    core tables: read (+ narrow, audited writes)
                                       │    cc_* tables: owned by the Control Center
                                       ├──► Marketplace admin API (refunds, payouts, order status)
                                       └──► Stripe · GA4 · Search Console · GitHub · Sentry · Resend (read-only)
```

## One database, two owners

The marketplace owns its schema (`users`, `orders`, `products`, `payments`, …), and its migrations stay in `roomsir-app`. The Control Center adds only `cc_*` tables, created by `server/migrations/*.sql` and tracked in `cc_schema_migrations`.

| Table | Purpose |
|---|---|
| `cc_admins`, `cc_sessions`, `cc_admin_tokens`, `cc_login_events` | Admin identities. These are separate from marketplace users. |
| `cc_audit_log` | Append-only. Triggers reject UPDATE, DELETE and TRUNCATE. |
| `cc_settings`, `cc_setting_versions`, `cc_feature_flags` | Versioned configuration. |
| `cc_events`, `cc_identity_links` | First-party analytics and cross-domain attribution. |
| `cc_content`, `cc_content_versions` | Website CMS: draft, then publish, with version history. |
| `cc_inquiries`, `cc_hotel_pipeline`, `cc_case_meta`, `cc_notes` | Inbox, partnership CRM, case assignment and internal notes. |
| `cc_expenses`, `cc_campaigns`, `cc_campaign_metrics` | Costs and campaign spend, for profit and ROAS. |
| `cc_privacy_requests` | GDPR requests. |
| `cc_health_checks` | Uptime history (30 days). |
| `cc_saved_reports`, `cc_preferences` | Per-admin saved views and UI preferences. |

Direct writes to core tables are limited to low-risk catalogue and moderation fields: product status and featured flag, review visibility, categories, hotels, and service-area activation. Each one is audited.

Anything with money or a state machine goes through the marketplace bridge, so its invariants keep holding:
- refunds
- payouts
- order and fulfilment status
- vendor approval

These include Stripe idempotency, inventory release and notifications.

## API layout (`server/src/routes`)

| Route | Contents |
|---|---|
| `auth` | Login, MFA, invitations, own security, preferences. |
| `dashboard` | KPIs with previous-period comparison, trends, attention counts, live activity. |
| `analytics` | Website, sections, conversions, SEO, marketplace, products, demand, retention, journey, geography, campaigns, native. |
| `resources` | Generic, whitelisted, paginated tables with CSV export (`services/resources.ts`). The UI's tables and the data explorer use this. |
| `manage` | Detail views and business actions per entity. |
| `finance` | Overview, waterfall, Stripe, refunds and payouts (via the bridge), ledger export. |
| `marketing` | CMS, campaigns, discounts. |
| `system` | Health, integrations, workflows (jobs), errors, deployments, database, backups. |
| `team`, `settings`, `insights`, `reports` | Governance, configuration, rule-based insights and saved views. |
| `public` | Collect, identify, inquiries, published content and flags. |

Every admin response is `no-store`. Errors are always shaped as `{ error: { code, message, details } }`.

## Front end (`apps/admin`)

- Routes are declared in `src/App.tsx`. Each one has a permission, matching the sidebar in `src/nav.ts`.
- Server state lives in TanStack Query. The date range lives in the URL, so views are shareable.
- Tables are server-paged. Their filters, sort and columns are kept in the URL and can be saved as views.
- Design tokens are CSS variables in `src/index.css`, with light and dark themes. The chart palette passed the colour-vision checks in both modes.
