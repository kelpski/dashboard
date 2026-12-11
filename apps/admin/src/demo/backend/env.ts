/** Demo replacement for server/src/env.ts: fixed settings for the in-browser API. No integrations are configured. */
const none = undefined as string | undefined;
const list: string[] = [];

export const env = {
  NODE_ENV: 'development' as 'development' | 'test' | 'production',
  PORT: 0,
  CC_ENVIRONMENT: 'development' as 'development' | 'staging' | 'production',
  DATABASE_URL: 'pglite',
  ADMIN_URL: location.origin,
  CC_ENCRYPTION_KEY: none,
  SESSION_HOURS: 12,
  SESSION_IDLE_MINUTES: 240,
  ADMIN_IP_ALLOWLIST: list,
  CC_COLLECT_ORIGINS: list,
  CC_INTERNAL_IPS: list,
  CC_IDENTIFY_KEY: none,
  MARKETING_URL: none,
  MARKETPLACE_URL: none,
  MARKETPLACE_API_URL: none,
  MARKETPLACE_SERVICE_EMAIL: none,
  MARKETPLACE_SERVICE_PASSWORD: none,
  STRIPE_READ_KEY: none,
  GITHUB_TOKEN: none,
  GITHUB_REPOS: list,
  SENTRY_AUTH_TOKEN: none,
  SENTRY_ORG: none,
  SENTRY_PROJECTS: list,
  RESEND_API_KEY: none,
  DISCORD_ALERTS_WEBHOOK_URL: none,
  GOOGLE_SERVICE_ACCOUNT_JSON_B64: none,
  GA4_PROPERTY_ID: none,
  SEARCH_CONSOLE_SITE: none,
};

export const stripeMode = null as 'live' | 'test' | null;
