# Durable admin audit storage

The admin audit persistence foundation is implemented in `lib/admin/audit-store.js` with its original PostgreSQL schema in `db/migrations/0001_admin_audit.sql`. The production Supabase project is `supabase-camel-fence`; its initial audit migration is tracked under `supabase/migrations/20261225120559_pool_shield_admin_audit.sql`.

## Guarantees

- Each append runs in a database transaction and acquires a transaction-scoped PostgreSQL advisory lock before allocating the next event number.
- Events form a SHA-256 hash chain. Every event stores the previous event hash and its own event hash.
- Database triggers reject UPDATE, DELETE and TRUNCATE operations on the audit table.
- Row-level security is enabled and forced. The `anon` and `authenticated` roles have no table privileges; the table is backend-only.
- The application rejects metadata keys likely to contain credentials, tokens, private keys, cookies or RPC URLs, and bounds metadata size and nesting.
- `verifyAdminAuditChain` recomputes the chain and identifies the first broken link or modified event.

This is tamper-evident, not tamper-proof against a database owner or superuser. For stronger assurance, periodically anchor the latest chain hash in an independently controlled immutable store or external audit system.

## Integration contract

The store accepts a PostgreSQL client implementing `query`. `appendAdminAuditEventInTransaction` appends without committing, allowing `runAuditedAdminMutation` to place a privileged database change and its success audit event in the same transaction. If the audit append fails, the mutation is rolled back. Failed operations are recorded in a separate transaction when the database remains available. External side effects must be represented by an outbox row committed in the same transaction and processed idempotently after commit.

## Current deployment boundary

- Supabase project `supabase-camel-fence` is active and healthy.
- The append-only audit table and its triggers are deployed.
- RLS is enabled and forced; direct `anon` and `authenticated` access is denied. Verification confirmed those roles cannot SELECT or INSERT.
- Rechecked against the live database on 2026-12-26: RLS is enabled and forced; the dedicated writer can SELECT/INSERT but cannot UPDATE/DELETE/TRUNCATE; `anon` and `authenticated` cannot SELECT; two non-internal audit-table triggers are present.
- Supabase's security, performance and health checks completed. The outstanding security warning is that leaked-password protection is disabled. Three audit indexes are reported unused because the audit table is currently empty; they are retained because they support planned actor/action/target investigations.
- The separate Vercel admin root now includes a pinned PostgreSQL driver, a bounded server-side connection pool, a restricted-role URL validator, a schema-qualified audit store and a read-only `GET /api/audit` endpoint guarded by `audit:read`.
- The audit endpoint writes a server-derived `audit:read` event after each successful read; request IDs are generated server-side, and actor/action/target/outcome values are never accepted from the browser.
- Audit reads are limited to 30 requests per verified admin subject per 60-second shared window. The endpoint fails closed with HTTP 503 if the shared Upstash/KV rate-limit service is missing or unavailable, and returns HTTP 429 when the quota is exceeded. Configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or the supported `KV_REST_API_URL` / `KV_REST_API_TOKEN` pair) in the separate admin project's server-side environment before enabling the endpoint.
- Admin session verification is limited to 20 requests per source IP per 60-second shared window, using the same Upstash/KV service. It also fails closed with HTTP 503 when the shared limiter is missing or unavailable and returns HTTP 429 when exceeded.
- The root and separate admin application copies of the OIDC verifier, RBAC and route guard are kept byte-for-byte synchronized. Route-inventory tests require each protected admin API route to use a registered permission and remain GET-only; a mirror test prevents security-module drift.
- The OIDC verifier rejects non-JWT token types, RSA keys below 2048 bits and ES256 keys that are not P-256; regression tests run against the deployed admin copy.
- The dedicated `pool_shield_audit_writer` role has login enabled, `public` schema usage, SELECT/INSERT table privileges and matching RLS policies. Live database inspection confirmed UPDATE, DELETE and TRUNCATE privileges are false, and role creation, database creation, RLS bypass, superuser and replication are disabled.
- The database credential has been reset for the dedicated role. The Vercel `ADMIN_DATABASE_URL` Preview variable is not yet configured, and no real application connection or live write test has been performed.
- The admin UI includes Supabase password sign-in, TOTP enrollment/challenge/verification and in-memory access/refresh-token handling. Live browser authentication, verified MFA, trusted role provisioning and database connectivity remain outstanding; the audit API stays unavailable until those gates are satisfied.
- `admin/scripts/audit-db-smoke.js` provides a Preview-only live check of the restricted role, SELECT/INSERT-only privileges, append and full-chain verification. It writes one clearly labeled smoke-test event and must be run only after `ADMIN_DATABASE_URL` is configured.
- No privileged admin mutation route has been enabled.

## Required before enabling admin mutations

1. Store the dedicated role's connection URI only in the separate admin Vercel project's Preview environment as an encrypted `ADMIN_DATABASE_URL`; use the Supabase Session pooler and the `pool_shield_audit_writer.<project-ref>` username. URL-encode reserved password characters. Never use `postgres`, `service_role` or a browser-exposed key.
2. Confirm the deployment installs `admin/package.json` dependencies and that `pg` connects using TLS certificate verification.
3. Complete the Supabase Auth sign-in/session flow and verify asymmetric JWT signing, JWKS, active account status and MFA claims before allowing the audit endpoint to be used.
4. Run the admin CI tests and `npm run test:db --prefix admin` against Preview. The live smoke test verifies role privileges, appends a labeled test event and verifies the full hash chain; separately test that anon/authenticated roles remain denied and UPDATE/DELETE/TRUNCATE triggers reject mutation.
5. Use `runAuditedAdminMutation` for every future privileged database change, with server-defined action/target values and narrow permissions.
6. Fail closed for privileged mutations if the audit append fails.
7. Never log raw IP addresses, credentials, wallet secrets, full payment payloads or bearer tokens.
8. Keep production credentials and privileged routes disabled until external review and explicit approval.
