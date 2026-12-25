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
- Supabase's security, performance and health checks completed. The only security finding is an informational notice that the intentionally policy-less, backend-only table has RLS enabled without a client policy.
- No admin application database connection or privileged mutation route has been enabled yet.

## Required before enabling admin mutations

1. Provision a dedicated database identity with only the required privileges; do not use a browser-exposed key or expose `service_role`.
2. Add the database connection string only as a server-side Vercel environment variable.
3. Wire a bounded PostgreSQL connection pool into the admin application.
4. Use `runAuditedAdminMutation` for every privileged database change, with server-defined action/target values and narrow permissions.
5. Fail closed for privileged mutations if the audit append fails.
6. Never log raw IP addresses, credentials, wallet secrets, full payment payloads or bearer tokens.
7. Test rollback, append-only triggers, hash-chain verification and access denial before enabling any mutation route.
