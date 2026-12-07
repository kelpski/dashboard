import { describe, expect, it } from 'vitest';
import { can, canManageRole, ROLES, ROLE_PERMISSIONS, PERMISSIONS } from './permissions';
import { resolveRange, pctChange } from './range';
import { METRICS, PRESETS, METRIC_MAP } from './metrics';

describe('permissions', () => {
  it('owner has every permission; analyst cannot mutate anything', () => {
    for (const p of Object.keys(PERMISSIONS)) expect(can('owner', p as any)).toBe(true);
    const mutating = Object.keys(PERMISSIONS).filter((p) => /manage|refund|payouts|publish|operate|expenses|export|pii/.test(p));
    for (const p of mutating) expect(can('analyst', p as any) && p !== 'reports.export').toBe(false);
  });
  it('only finance roles and above can refund', () => {
    const refunders = ROLES.filter((r) => can(r, 'finance.refund'));
    expect(refunders.sort()).toEqual(['admin', 'finance_manager', 'owner', 'super_admin']);
  });
  it('role management respects rank', () => {
    expect(canManageRole('owner', 'owner')).toBe(true);
    expect(canManageRole('super_admin', 'owner')).toBe(false);
    expect(canManageRole('super_admin', 'admin')).toBe(true);
    expect(canManageRole('admin', 'analyst')).toBe(false); // admin lacks team.manage
  });
  it('every role grants only known permissions', () => {
    for (const r of ROLES) for (const p of ROLE_PERMISSIONS[r]) expect(PERMISSIONS).toHaveProperty(p);
  });
});

describe('ranges', () => {
  const now = new Date('2026-12-07T15:00:00Z');
  it('last 7 days ends tomorrow 00:00 and previous window is equally long', () => {
    const r = resolveRange('7d', undefined, now);
    expect(r.to.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(r.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(r.prevFrom!.toISOString()).toBe('2026-11-24T00:00:00.000Z');
  });
  it('custom range is inclusive of the end date', () => {
    const r = resolveRange(undefined, { from: '2026-11-01', to: '2026-11-30' }, now);
    expect(r.to.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
  it('all-time has no comparison', () => expect(resolveRange('all', undefined, now).prevFrom).toBeNull());
  it('pctChange avoids division by zero', () => {
    expect(pctChange(5, 0)).toBeNull();
    expect(pctChange(0, 0)).toBe(0);
    expect(pctChange(150, 100)).toBe(50);
  });
});

describe('metrics', () => {
  it('presets reference defined metrics', () => {
    for (const p of Object.values(PRESETS)) for (const k of p.metrics) expect(METRIC_MAP[k]).toBeDefined();
    expect(new Set(METRICS.map((m) => m.key)).size).toBe(METRICS.length);
  });
});
