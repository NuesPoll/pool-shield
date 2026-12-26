# Pool Shield — Independent Security Review Handoff

## Review status

This document describes the review branch `feature/pool-shield-audit-review`. It is a review aid, not a security certification or a claim that the application is production-ready.

- Pull request: [#15 — Consolidate Pool Shield pre-audit security and product hardening](https://github.com/NuesPoll/pool-shield/pull/15)
- Production branch: `main` (not changed by this handoff document)
- Deployment: no deployment is performed by this document.
- Operating model: non-custodial; the admin control plane must not request wallet private keys or sign/move user funds.

## Architecture in scope

### Public application

The public application is designed around read-only Solana and Meteora DLMM intelligence. RPC access is intended to use explicit read-method allowlists, bounded requests, HTTPS endpoint validation, timeouts, health-aware fallback, and shared rate limiting. Transaction submission is not part of the read client.

Billing code contains invoice/payment verification and ledger primitives. These primitives must not be interpreted as evidence that live payment collection, settlement, or subscription provisioning is operational.

### Admin control plane

The admin application is isolated in the `admin/` project root and uses a separate Vercel project. It includes a browser password sign-in flow against the pinned Supabase Auth project, TOTP enrollment/verification, and a server-side OIDC/JWKS verifier for protected API requests. Live browser sign-in, verified MFA and trusted role provisioning remain outstanding.

Authorization is deny-by-default and role/permission based. Sensitive permissions require an MFA assurance claim. The admin UI is read-only in its current implementation; visible unavailable metrics are intentional and must not be represented as live telemetry.

### Audit storage

The Supabase migration creates `public.admin_audit_events` as a backend-only table with forced RLS, no Data API grants for `anon` or `authenticated`, append-only triggers, and a SHA-256 hash chain. The dedicated database role is intended to have SELECT and INSERT only.

The hash chain is tamper-evident, not tamper-proof against a database owner or superuser. Independent backups, privileged database access monitoring, and external log retention remain separate operational controls.

## Verification already recorded

The JWT lifetime and admin route-inventory hardening passed GitHub Actions. The latest completed full CI run before the subsequent billing-signature change passed:

- Unit and API tests
- Admin API tests
- Server and security syntax checks
- Browser JavaScript syntax checks

The repository includes tests for OIDC verification (including separate maximum token age and lifetime), exhaustive role/permission combinations, admin route authorization and permission inventory, mirrored security-module consistency, audit-store chaining, audited-mutation rollback behavior, database URL restrictions, audit API pagination/authorization, and session API behavior. Solana payment-signature parsing now requires exactly 64 decoded bytes. The latest full GitHub Actions run on commit `2aae467188594049be09b5f2e53729e888521ee0` passed all steps. The browser audit panel is wired to the authenticated API, but a real-browser verification is still outstanding.

A passing CI run is evidence that those automated checks passed at that commit. It is not evidence of successful live Supabase connectivity, browser-based sign-in, MFA enrollment, or production deployment.

## Outstanding verification — do not treat as complete

1. **Browser authentication:** complete an end-to-end sign-in and TOTP enrollment/verification test against the intended Preview deployment.
2. **Admin provisioning:** verify the invited administrator's active account metadata, assigned role, and verified TOTP factor before granting privileged access. Never grant `super_admin` merely to make a test pass.
3. **Audit database connectivity:** configure the restricted `ADMIN_DATABASE_URL` only in the Admin Preview environment, then run `npm run test:db` from `admin/`. Confirm the actual database role and SELECT/INSERT-only privileges.
4. **Audit chain operations:** verify append, read, pagination, and chain integrity against the live database. Confirm failure behavior and alerting.
5. **UI/data integration:** the current control room is a navigation and presentation shell. Its indicators are placeholders; live pool, risk, billing, infrastructure, and audit panels are not yet a fully integrated operational dashboard.
6. **Supabase Auth hardening:** enable leaked-password protection and record the disposition of each finding. The current Supabase security advisor reports this as a warning.
7. **Operational controls:** review secret rotation, backup/restore, incident response, rate-limit behavior, monitoring, and recovery procedures.
8. **Dependency reproducibility:** root and admin package lockfiles are currently absent; generate and commit both, then move CI to deterministic `npm ci` installs before release.\n9. **Production release:** review and approve PR #15 separately. No merge or production deployment is implied by this document.

## Suggested reviewer sequence

1. Review the threat model and trust boundaries: public browser, Vercel serverless routes, Supabase Auth, Supabase Postgres, and Solana RPC providers.
2. Review OIDC/JWKS validation, role mapping, MFA enforcement, and all admin API authorization boundaries.
3. Review the audit schema, database grants, append-only enforcement, hash-chain construction, and transaction coupling for privileged mutations.
4. Review RPC failover and confirm read-only restrictions cannot be bypassed.
5. Run the repository test suites and inspect the live Preview only when deployment capacity is available.
6. Record findings with severity, affected component, reproducible evidence, remediation, and retest result.

## Reproducible checks

From the repository root:

```sh
npm ci
npm test
```

For the admin package:

```sh
cd admin
npm ci
npm test
```

The live database smoke test is deliberately separate and requires the restricted Preview-only `ADMIN_DATABASE_URL`:

```sh
npm run test:db
```

Do not run the live database smoke test against Production without a separately approved test plan. It writes a clearly labelled smoke-test event.

## Security handling

- Do not commit secrets, access tokens, private keys, recovery codes, or database connection strings.
- Do not paste secret values into pull requests, issues, chat, or audit metadata.
- Use a dedicated restricted database role; do not substitute the Supabase service-role or postgres owner credentials.
- Keep production deployment, role grants, and privileged account provisioning behind explicit owner approval.
