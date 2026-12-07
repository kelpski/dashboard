# Integrations

Every integration is optional. Missing credentials show as *Not configured* on **Platform → Integrations**, and the related pages explain what they need. No numbers are invented in their place.

| Integration | Variables | Access to grant |
|---|---|---|
| Marketplace admin API (actions) | `MARKETPLACE_API_URL`, `MARKETPLACE_SERVICE_EMAIL`, `MARKETPLACE_SERVICE_PASSWORD` | A dedicated marketplace user with role `admin`, used only by the Control Center. Rotate its password like any other secret. |
| Stripe (read) | `STRIPE_READ_KEY` | A **restricted key** with read access to Balance, Payouts, Disputes, Events and Connect accounts. Test keys are labelled TEST MODE. |
| Google Analytics 4 | `GOOGLE_SERVICE_ACCOUNT_JSON_B64`, `GA4_PROPERTY_ID` | Create a service account in Google Cloud and enable the *Analytics Data API*. Add the service account's email as a **Viewer** on the GA4 property. Base64-encode the JSON key: `base64 -w0 key.json`. |
| Search Console | the same service account, plus `SEARCH_CONSOLE_SITE` (for example `sc-domain:roomsir.com`) | Enable the *Search Console API*. Add the service account as a **Restricted** user on the property. |
| GitHub | `GITHUB_TOKEN`, `GITHUB_REPOS` | A fine-grained token with read-only Contents, Actions and Deployments on those repositories. |
| Sentry | `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECTS` | An auth token with `project:read` and `event:read`. Each app must also install the Sentry SDK. |
| Resend | `RESEND_API_KEY` | A read-only key, used for health checks. |
| Discord | `DISCORD_ALERTS_WEBHOOK_URL` | An incoming webhook for Control Center alerts. |
| Health checks | `MARKETING_URL`, `MARKETPLACE_URL`, `MARKETPLACE_API_URL` | Public URLs; checked every 5 minutes. |

## First-party analytics

See [analytics.md](analytics.md). Collection needs `CC_COLLECT_ORIGINS`, which lists the public sites' origins. Cross-domain identity linking needs `CC_IDENTIFY_KEY`, which is shared with the marketplace API only.

## App stores

App Store Connect and Google Play appear as *Not available* until native apps exist. The event schema already accepts `platform: ios | android`, so the **Native apps** page fills in once apps send events.
