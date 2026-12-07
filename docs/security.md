# Security

## Authentication

- Accounts are **invite-only**. Owners and super admins create single-use links (72 h for invitations, 24 h for resets). The database stores only token hashes. There is no public sign-up.
- Passwords need at least 12 characters and are hashed with scrypt. After 5 failed attempts the account locks for 15 minutes. Login responses are identical for unknown emails and wrong passwords.
- **Two-factor authentication is mandatory.** It uses TOTP (RFC 6238); the secret is encrypted at rest with AES-256-GCM (`CC_ENCRYPTION_KEY`). Each code works only once, because the last accepted time step is stored and updated atomically. You also get eight single-use recovery codes, stored hashed.
- Sessions use the cookie `__Host-rs_cc` (`rs_cc` in development), with `HttpOnly`, `Secure` and `SameSite=Strict`. They expire after an absolute lifetime (`SESSION_HOURS`) and an idle timeout (`SESSION_IDLE_MINUTES`).
- Sessions are revoked when:
  - the password changes;
  - the role changes;
  - the account is suspended;
  - a user signs out elsewhere.

## Request protection

- **CSRF:** every request to the admin API must carry `x-requested-with: roomsir-cc`, and any `Origin` header must equal `ADMIN_URL`. The cookie is also SameSite=Strict.
- Optional `ADMIN_IP_ALLOWLIST` adds a network-level restriction, for example a VPN.
- Headers:
  - `/api` gets `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
  - The SPA gets a same-origin-only CSP with no inline scripts and no `data:` fonts.
  - Both get HSTS, `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`.
- Public endpoints use CORS limited to `CC_COLLECT_ORIGINS`, are rate limited per IP, and validate input with zod. They cannot read anything private.

## Authorisation

- There are ten roles, mapped to permissions in `packages/shared/src/permissions.ts`.
- The API enforces every permission. The UI only hides what you can't use.
- Roles are hierarchical: you can only grant or change roles below your own. The last active owner cannot be demoted or suspended.
- Personal data (email, phone, addresses) is masked unless the role has `customers.pii`. This applies to tables, detail views and CSV exports alike.
- The data explorer exposes only registered tables and whitelisted columns. There is no SQL console. Secrets such as token hashes, password hashes and Stripe secrets are never selected.
- High-value refunds above `finance.refund_limit_without_owner` need an owner or super admin.

## Audit

`cc_audit_log` records:
- the actor and role;
- the action and entity;
- before and after values;
- the reason (required for sensitive actions);
- IP, user agent and request id.

Triggers make the table append-only. Exports are audited too.

## Exports

CSV cells that begin with `= + - @` or a tab or carriage return are prefixed with `'`, which blocks formula injection. Exports are capped at 50,000 rows.

## Secrets

All credentials are server-side environment variables, and the UI never displays them. Use read-only, restricted keys for Stripe, GitHub, Sentry and Google. `.env` files are git-ignored.

## Before go-live checklist

- [ ] `NODE_ENV=production`, `CC_ENVIRONMENT=production`, HTTPS only, `ADMIN_URL=https://admin.roomsir.com`
- [ ] Unique `CC_ENCRYPTION_KEY`, stored in the host's secret manager and backed up separately (without it, all TOTP secrets are lost)
- [ ] Database role with only the needed grants
- [ ] `ADMIN_IP_ALLOWLIST` decided
- [ ] Owner account created through the CLI, with two-factor enrolled; the invitation link sent over a trusted channel
- [ ] Restore test recorded on the Backups page
