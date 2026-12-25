# Durable admin audit storage

The admin audit persistence foundation is implemented in `lib/admin/audit-store.js` with its PostgreSQL schema in `db/migrations/0001_admin_audit.sql`.

## Guarantees

- Each append runs in a database transaction and acquires a transaction-scoped PostgreSQL advisory lock before allocating the next event number.
- Events form a SHA-256 hash chain. Every event stores the previous event hash and its own event hash.
- Database triggers reject UPDATE, DELETE and TRUNCATE operations on the audit table.
- The application rejects metadata keys likely to contain credentials, tokens, private keys, cookies or RPC URLs, and bounds metadata size and nesting.
- `verifyAdminAuditChain` recomputes the chain and identifies the first broken link or modified event.

This is tamper-evident, not tamper-proof against a database owner or superuser. For stronger assurance, periodically anchor the latest chain hash in an independently controlled immutable store or external audit system.

## Integration contract

The store accepts a PostgreSQL client implementing `query`. `appendAdminAuditEventInTransaction` appends without committing, allowing the new `runAuditedAdminMutation` helper to place the privileged database change and its success audit event in the same transaction. If the audit append fails, the mutation is rolled back. Failed operations are recorded in a separate transaction when the database remains available. External side effects must be represented by an outbox row committed in the same transaction and processed idempotently after commit.

The caller must:

1. Use a dedicated database identity with only the required privileges.
2. Apply the migration before enabling privileged operations.
3. Use `runAuditedAdminMutation` for privileged database changes, with server-defined action/target values and a narrow permission.
4. Fail closed for privileged mutations if the audit append fails.
5. Never log raw IP addresses, credentials, wallet secrets, full payment payloads or bearer tokens.

The database provider and connection pool are not provisioned by this change. Set up a managed PostgreSQL service and server-only connection string before wiring the store into admin routes. No privileged admin mutation endpoint is enabled until that integration exists.
