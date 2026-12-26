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

The admin Vercel project has Preview-only OIDC configuration scaffolding for the audit branch. This does not prove sign-in works: asymmetric JWT signing, JWKS publication, MFA configuration and initial administrator provisioning remain pending. The admin root now includes its own PostgreSQL driver, bounded connection pool, strict restricted-role connection-string validation and a read-only, permission-guarded audit API. The dedicated Supabase database role and RLS policies are provisioned, but `ADMIN_DATABASE_URL` is not configured and no live application connection has been tested.

Before enabling privileged operations:

1. Select and connect the identity provider.
2. Configure the OIDC issuer, audience, JWKS URL, role claim, active-account claim and MFA assurance claim as server-only environment variables.
3. Ensure roles and account status are server-managed claims, not user-editable profile metadata.
4. Configure the restricted Session-pooler URI as encrypted Preview-only `ADMIN_DATABASE_URL`; never use the database owner or Supabase `service_role` identity.
5. Complete the admin browser sign-in/session-token integration and verify account disablement, token expiry, MFA step-up and signing-key rotation.
6. Run the admin API tests and a real Preview-only audit append/read/hash-chain smoke test.
7. Add a route-inventory test that fails if a privileged route is unguarded.
8. Use `runAuditedAdminMutation` for every future privileged database mutation; fail closed if audit persistence fails.
9. Keep all external side effects behind a transactional outbox and make consumers idempotent.
10. Verify direct API access, RLS isolation, append-only triggers and audit-chain tampering.

## Important limits

Hash chaining is tamper-evident, not tamper-proof against a database owner or superuser. A separate immutable audit anchor is required for stronger assurance. No user wallet private keys are collected or held by the admin project.
