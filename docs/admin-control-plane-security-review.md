# Admin control-plane security review guide

## Current perimeter

The separate `pool-shield` Vercel project has Vercel SSO protection enabled for all deployments. The public application is a separate Vercel project and does not host the admin control plane.

The admin interface is currently read-only. `GET /api/session` verifies a configured OIDC bearer token and returns a minimal session identity. No endpoint is enabled to change risk settings, billing records, users, protocol configuration or wallet state.

## Security foundations in this branch

- Explicit deny-by-default RBAC roles and permission allowlists.
- RS256/ES256 OIDC token verification against an HTTPS JWKS endpoint.
- Exact issuer/audience checks, expiry/not-before checks, active-account claim requirement and authorized-party validation for multi-audience tokens.
- MFA derived only from a signed, configured assurance claim.
- Append-only PostgreSQL audit schema with UPDATE/DELETE/TRUNCATE prevention triggers.
- SHA-256 hash-chained audit events and chain verification.
- Atomic audited-mutation helper: a database mutation and its success audit event share one transaction; audit failure rolls back the mutation.

## Deployment configuration gap

The admin Vercel project currently has no application environment variables configured. The OIDC verifier and PostgreSQL audit store are therefore tested code foundations, not a live identity/database integration.

Before enabling privileged operations:

1. Select and connect the identity provider.
2. Configure the OIDC issuer, audience, JWKS URL, role claim, active-account claim and MFA assurance claim as server-only environment variables.
3. Ensure roles and account status are server-managed claims, not user-editable profile metadata.
4. Provision managed PostgreSQL and configure its server-only connection pool.
5. Apply `db/migrations/0001_admin_audit.sql`.
6. Wire the OIDC guard into every admin API route and use `runAuditedAdminMutation` for every privileged database mutation.
7. Add a route-inventory test that fails if a privileged route is unguarded.
8. Keep all external side effects behind a transactional outbox and make consumers idempotent.
9. Verify account disablement, token expiry, MFA step-up, key rotation, direct API access and audit-chain tampering.

## Important limits

Hash chaining is tamper-evident, not tamper-proof against a database owner or superuser. A separate immutable audit anchor is required for stronger assurance. No user wallet private keys are collected or held by the admin project.
