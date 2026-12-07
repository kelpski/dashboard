import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile) && process.env.NODE_ENV !== 'test') process.loadEnvFile(envFile);

const opt = z.string().optional().transform((v) => (v ? v : undefined));
const list = z.string().optional().transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(8790),
  CC_ENVIRONMENT: z.enum(['development', 'staging', 'production']).default('development'),
  DATABASE_URL: z.string().default('postgresql://roomsir:roomsir@localhost:5432/roomsir'),
  ADMIN_URL: z.string().default('http://localhost:5174'),
  CC_ENCRYPTION_KEY: opt,
  SESSION_HOURS: z.coerce.number().min(1).max(24).default(12),
  SESSION_IDLE_MINUTES: z.coerce.number().min(5).max(240).default(60),
  ADMIN_IP_ALLOWLIST: list,
  CC_COLLECT_ORIGINS: list,
  CC_INTERNAL_IPS: list,
  CC_IDENTIFY_KEY: opt,
  MARKETING_URL: opt,
  MARKETPLACE_URL: opt,
  MARKETPLACE_API_URL: opt,
  MARKETPLACE_SERVICE_EMAIL: opt,
  MARKETPLACE_SERVICE_PASSWORD: opt,
  STRIPE_READ_KEY: opt,
  GITHUB_TOKEN: opt,
  GITHUB_REPOS: list,
  SENTRY_AUTH_TOKEN: opt,
  SENTRY_ORG: opt,
  SENTRY_PROJECTS: list,
  RESEND_API_KEY: opt,
  DISCORD_ALERTS_WEBHOOK_URL: opt,
  GOOGLE_SERVICE_ACCOUNT_JSON_B64: opt,
  GA4_PROPERTY_ID: opt,
  SEARCH_CONSOLE_SITE: opt,
});

export const env = schema.parse(process.env);

if (!env.CC_ENCRYPTION_KEY || Buffer.from(env.CC_ENCRYPTION_KEY, 'base64').length !== 32) {
  if (env.NODE_ENV === 'production') throw new Error('CC_ENCRYPTION_KEY must be 32 random bytes, base64-encoded.');
  console.warn('[cc] CC_ENCRYPTION_KEY missing or invalid — using an insecure development key. Never do this in production.');
}
if (env.NODE_ENV === 'production' && !env.ADMIN_URL.startsWith('https://')) throw new Error('ADMIN_URL must be https in production.');

export const stripeMode = env.STRIPE_READ_KEY ? (/_live_/.test(env.STRIPE_READ_KEY) ? 'live' : 'test') : null;
