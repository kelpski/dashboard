import type { MiddlewareHandler } from 'hono';
import { ApiError, clientIp } from './http';

/**
 * In-memory fixed-window limiter per instance. Account lockout for sign-in is
 * stored in the database (cc_admins.failed_logins / locked_until), so it holds
 * across instances; this limiter is an extra per-IP brake.
 */
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(name: string, max: number, windowMs: number): MiddlewareHandler {
  return async (c, next) => {
    if (process.env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT) return next();
    const key = `${name}:${clientIp(c)}`;
    const now = Date.now();
    const b = buckets.get(key);
    if (!b || b.reset < now) buckets.set(key, { n: 1, reset: now + windowMs });
    else if (++b.n > max) {
      c.header('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      throw new ApiError(429, 'rate_limited', 'Too many requests. Please wait and try again.');
    }
    await next();
  };
}
const t = setInterval(() => { const n = Date.now(); for (const [k, b] of buckets) if (b.reset < n) buckets.delete(k); }, 60_000) as any;
t.unref?.();
