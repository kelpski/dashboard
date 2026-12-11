/** Demo replacement for server/src/migrate.ts: the snapshot is already migrated. */
import { pool } from './db';

export async function migrate() {}
export async function migrationStatus() {
  const applied = await pool.query('SELECT name, applied_at FROM cc_schema_migrations ORDER BY name').catch(() => ({ rows: [] as any[] }));
  const core = await pool.query('SELECT name, applied_at FROM schema_migrations ORDER BY name').catch(() => ({ rows: [] as any[] }));
  return {
    controlCenter: applied.rows.map((r: any) => ({ name: r.name, appliedAt: r.applied_at })),
    marketplace: core.rows.map((r: any) => ({ name: r.name, appliedAt: r.applied_at })),
  };
}
