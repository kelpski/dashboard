# Backups and restore

The database provider owns the backups (for example Supabase, Neon, RDS or Render Postgres). The Control Center **records** the policy and proves it with restore tests. It never handles backup files and has no restore button, on purpose.

## Policy (document it on Platform → Backups)

- Daily snapshots plus point-in-time recovery (WAL), if the provider offers it.
- Keep backups for at least 7 days, and 30 if the plan allows.
- `CC_ENCRYPTION_KEY` is stored **separately** from database backups. Without it, a restored database has unusable TOTP secrets: everyone must re-enrol two-factor, and owners must reset it with the CLI.

## Restore test (at least quarterly)

1. In the provider console, restore the latest point into a **new** database (staging or scratch). Never restore over production.
2. Point a staging Control Center at it. Check that sign-in works and that the dashboard figures match production for a past period.
3. Check that the audit log has no gaps around the recovery point.
4. On **Platform → Backups**, record the restore test with the recovery point and the result. It goes into the audit log.
5. Delete the scratch database.

## Real recovery

1. Freeze writes: put the marketplace into maintenance, and stop the Control Center and the marketplace worker.
2. Restore in the provider console, using point-in-time recovery to just before the incident.
3. Rotate any credentials that may have been exposed.
4. Restart the services and check **System health**.
5. Record what happened. The audit log of the restored database shows the state at the recovery point.
