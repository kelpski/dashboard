# First-party analytics

The Control Center has its own event store (`cc_events`). It records only visitors who **opted in**, and it respects Global Privacy Control and Do Not Track. Bots and internal IPs are flagged and excluded from reports.

## Adding the tracker to a site

`packages/analytics` has no dependencies. Copy it, or depend on it through the workspace, then:

```ts
import { createTracker, observeSections, observeScrollDepth } from '@roomsir-cc/analytics';

export const analytics = createTracker({
  endpoint: 'https://admin.roomsir.com/api/public/collect',
  platform: 'marketing',            // 'marketplace' on app.roomsir.com
  environment: import.meta.env.PROD ? 'production' : 'development',
  appVersion: import.meta.env.VITE_COMMIT_SHA,
});

// Consent banner
acceptButton.onclick = () => analytics.setConsent(true);
rejectButton.onclick = () => analytics.setConsent(false);   // also deletes stored identifiers

// Page and section tracking (marketing site)
analytics.track('marketing_page_view');
observeSections(analytics);       // elements with data-rs-section="how-it-works"
observeScrollDepth(analytics);    // 25/50/75/90/100 %

// Links into the marketplace carry the anonymous id, but only with consent
cta.href = analytics.decorateLink('https://app.roomsir.com/');
cta.onclick = () => analytics.track('marketplace_redirect', { cta: 'hero' });
```

The allowed event names and property keys are defined in `packages/shared/src/events.ts`. The collector drops unknown properties.

**Never** put names, emails, phone numbers or anything a visitor typed into event properties.

## Cross-domain journey

1. `roomsir.com` → the link carries `rs_aid` → the marketplace tracker adopts it (only after consent there too).
2. After sign-in, the marketplace API calls `POST /api/public/identify` server-to-server. It sends the `x-cc-identify-key: $CC_IDENTIFY_KEY` header and `{ consent: 'analytics', anonId, userId }`.
3. The **Customer journey** page joins visits, CTA clicks, sessions, carts and orders, including first-touch attribution.

## Data quality

Each event carries a UUID `eventId`, so resending is deduplicated. The collector also:
- rejects timestamps more than 7 days away from server time;
- strips query strings from pages;
- treats moves between Roomsir domains as internal rather than as referrals.
