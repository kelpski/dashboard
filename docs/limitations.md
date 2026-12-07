# Limitations and roadmap

These are known gaps, stated plainly so nothing in the UI suggests more than exists.

## Not yet connected (UI shows *Not configured* until credentials are set)
GA4, Search Console, Stripe read access, GitHub deployments, Sentry, and the marketplace admin bridge. Without the bridge, refunds, payouts and order-status actions stay disabled.

## Requires changes in other repositories (not made here)

- **Analytics on the sites:** `roomsir.com` and the marketplace must add `packages/analytics` and a consent banner. Until then, website, section, conversion and journey reports show no data.
- **Identity linking:** the marketplace API must call `/api/public/identify` after sign-in.
- **Content and flags:** the public sites must read `/api/public/content/:site` and `/api/public/flags`. Until they do, published content and flags have no effect on them.
- **Settings:** the marketplace still takes some values from its own environment (`DEFAULT_COMMISSION_BPS`, `PRODUCT_MODERATION`). Each setting states where it takes effect.

## Not possible through the marketplace today

- **Retrying failed payouts:** the marketplace API has no endpoint for it. Retry from Stripe and record the reason.
- **Suspending customer accounts:** the marketplace has no such state yet. You can sign customers out of every session.

## Other

- Campaign spend is entered manually or imported, because ad-platform APIs are not connected. ROAS and CAC are only as good as that input.
- Profit is an estimate: platform revenue, minus refunded commission, Stripe processing fees (where recorded) and recorded expenses.
- The native apps page stays empty until apps exist.
- Alert rules are evaluated when you view **Insights** and **Needs attention**. There are no push notifications yet; Discord alerts are ready once a webhook is set.

## Next steps

1. Connect the bridge and the read-only integrations, using [integrations.md](integrations.md).
2. Add the tracker and consent banner to both sites.
3. Have the public sites read content and flags.
4. Add scheduled email digests and Discord alerts for insight rules.
5. Add Sentry to all three apps.
