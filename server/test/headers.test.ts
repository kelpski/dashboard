import { describe, it, expect } from 'vitest';
import { app } from '../src/app';
import { signIn } from './helpers';

describe('security headers', () => {
  it('the JSON API forbids rendering and framing', async () => {
    const res = await app.request('/api/auth/session');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('cache-control')).toContain('no-store');
  });
  it('the admin app allows only same-origin scripts and is never framed', async () => {
    const res = await app.request('/orders');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });
  it('unknown API paths return a JSON 404', async () => {
    const res = await app.request('/api/does-not-exist', { headers: { 'x-requested-with': 'roomsir-cc' } });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('not_found');
  });
});

describe('integrations that are not configured', () => {
  it('SEO reports not configured instead of inventing data', async () => {
    const c = await signIn('analyst');
    const r = await c.get('/api/analytics/seo?range=30d');
    expect(r.status).toBe(200);
    expect(r.data.status).not.toBe('configured');
    expect(JSON.stringify(r.data)).not.toMatch(/"clicks":\s*[1-9]/);
  });
});
