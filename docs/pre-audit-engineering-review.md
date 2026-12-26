# Pool Shield — pre-audit engineering review

**Review date:** 26 December 2026  
**Review type:** Source inspection and automated regression review  
**Status:** Engineering quality pass completed; independent security audit and production-readiness gates remain open.

## Scope

This review covers the public scanner and Pool Explorer code in the OpenLP workstream, the admin control-room interface and its domain foundations, and the pre-audit polish branches stacked on those workstreams.

The review includes source inspection of browser event handlers, API routing and validation, Solana RPC configuration, Meteora read-only access, analytics boundaries, admin authorization policy, billing primitives, deployment headers, and CI workflows.

This is not a penetration test, formal smart-contract audit, live payment certification, or verification of Vercel project settings. No production deployment was changed by this review.

## Quality work completed

- Pool Explorer timestamps now identify API response time rather than browser render time.
- Pool Explorer disables request controls while loading, uses the API total for pagination when available, and reports active-bin retry/refresh state accurately.
- Active-bin UI rejects empty observation payloads and continues to disclose incomplete bin coverage and unvalued token amounts.
- Copy-link feedback now reflects the actual clipboard result; QR upload size is bounded and QR-generation failures are surfaced.
- Public product copy no longer describes the application as a student prototype. Risk, evidence and non-guarantee disclosures remain.
- Production RPC configuration now requires HTTPS, rejects embedded credentials and URL fragments, blocks redirects, and validates JSON-RPC response envelopes.
- RPC endpoint security checks are covered by automated tests.
- Admin reload behavior and timestamps now distinguish an interface reload from a live operational-data refresh.
- Admin integration states use neutral availability styling. Disconnected services remain disclosed; no fabricated pool, revenue, alert, or health metrics are shown.
- The admin hero no longer claims auditable operations without a durable audit service.
- The admin OIDC verifier now separates the 15-minute maximum token age from the one-hour maximum token lifetime, matching the configured Supabase access-token lifetime while still forcing periodic token refresh; regression tests cover the one-hour boundary.
- Admin route-inventory tests now require each protected route to declare a registered permission and remain GET-only; tests also prevent drift between duplicated public/admin OIDC, authorization and route-guard modules.
- The Supabase audit-writer migration history has been reconciled with the applied database migrations, including the explicit LOGIN capability migration. The writer password remains operator-managed and is not stored in repository migrations.

## Security posture observed

- The public and admin applications use separate deployment roots.
- The public server returns 404 for the admin path.
- Admin deployment headers include a restrictive Content Security Policy, HSTS, frame protections, nosniff, a restrictive permissions policy, and same-origin opener policy.
- Public API handlers restrict methods and validate scalar query parameters; repeated query parameters are rejected.
- Meteora bin reads are read-only and explicitly label an active-bin window as incomplete coverage.
- The RPC resilience helper has an explicit read-method allowlist and rejects transaction submission methods.
- Billing verification primitives require exact invoice/network/mint/recipient/amount matches and finalized successful transfer observations; they do not independently parse chain transactions.
- No user private-key custody or platform signing of user funds is implemented.

## Open production and audit gates

These are intentionally documented rather than hidden behind polished interface copy.

1. **Admin identity and authorization enforcement:** the branch now includes a Supabase Auth password/TOTP browser flow, server-side RS256/ES256 OIDC/JWKS verification, active-account and role-claim checks, and a deny-by-default guard on protected admin APIs. The audit API requires `audit:read`. End-to-end browser authentication, MFA enrollment, role provisioning, token expiry/refresh, and Vercel Authentication settings still require live verification.
2. **Durable audit records:** the append-only Supabase schema, restricted writer role, hash-chain store, audited-mutation helper, and permission-guarded read API are implemented. The Admin Preview database connection is not configured or live-tested, so durable audit operation is not yet verified. Supabase confirms the writer role can log in, has no elevated role attributes or role memberships, and retains SELECT/INSERT only; the actual application connection and append/read/hash-chain smoke test remain outstanding. Keep privileged mutations disabled until the database smoke test and live append/read/chain checks pass.
3. **Billing and reconciliation:** the current ledger/payment code is a domain foundation. A database with uniqueness/idempotency constraints, server-side Solana transaction parsing, invoice lifecycle, provider-specific webhook verification, settlement reconciliation, refunds and operational alerts are still required.
4. **RPC integration:** the Helius/Alchemy read-only client exists as a separate helper. It is not yet wired into the Meteora SDK connection or the scanner's RPC transport. The DLMM adapter currently reads SOLANA_RPC_URL. The scanner prefers HELIUS_RPC_URL, then SOLANA_RPC_URL, then ALCHEMY_RPC_URL, with RPC_URL retained as a legacy fallback. Provider failover and health reporting must be integrated and tested end-to-end before being represented as active.
5. **Rate limiting:** in-process maps are best-effort per instance, not a distributed quota. Confirm Vercel Firewall coverage and thresholds for every public endpoint; configure and test a shared limiter for scanner traffic if required by the launch threat model.
6. **Telemetry and operations:** pool ingestion, risk events, payment ledger, infrastructure health and admin audit data are not connected to the control room. Keep operational controls read-only until those services exist.
7. **Browser end-to-end coverage:** CI checks JavaScript syntax and backend/domain tests. A real-browser suite is still needed for camera permissions, QR upload, clipboard fallback, image/PDF export, responsive navigation, pagination races, and accessibility flows.
8. **Dependency reproducibility and supply chain:** neither the repository root nor `admin/` currently contains a committed package lockfile. CI now generates temporary lockfiles and installs both dependency trees with `npm ci` before tests, so each run tests against a lockfile-resolved graph; committing and reviewing the lockfiles is still required for reproducibility between runs. Patched `toml@5.0.1` and `jayson@5.1.0` overrides remove the other reported TOML/JSON-RPC transitive advisories. The audit gate allows only the documented `bigint-buffer` advisory chain through `@solana/buffer-layout-utils` → `@solana/spl-token` → `@meteora-ag/dlmm`; every other production advisory fails CI. This is an accepted, tracked upstream exception, not a claim that the advisory is fixed. No patched `bigint-buffer` release is available; Solana maintainers state the reported null-buffer trigger is not reachable through the current `Buffer.from()` call path. A longer-term SDK migration is still required to remove this legacy dependency chain. The current Meteora DLMM 1.9.17 published package still documents the legacy `Connection`/`PublicKey` interface, so web3.js v3 migration is deferred and tracked separately in `docs/solana-sdk-compatibility.md`.
9. **Deployment verification:** GitHub Actions CI passed after the JWT lifetime and route-inventory changes, including unit/API tests, admin API tests, server/security syntax, and browser JavaScript syntax. Vercel has reported Ready Preview deployments for an earlier branch commit; the newest commits still require fresh Preview verification. Production has not been verified. Do not treat CI success as deployment success.

## External auditor hand-off

Recommended audit sequence:

1. Review the public scanner's scoring methodology and source-data assumptions, including third-party liquidity-lock evidence and unknown/incomplete states.
2. Test API validation, rate limits, cache behavior, upstream failure handling, and RPC endpoint configuration.
3. Verify the Vercel admin deployment protection and attempt direct access to every admin route.
4. Review the authentication adapter, JWT age/lifetime policy, server-side permission matrix, MFA enforcement and route-inventory drift tests.
5. Review persistence, idempotency, webhook verification, and on-chain payment parsing before enabling billing.
6. Perform browser-based testing across supported mobile and desktop browsers.
7. Confirm environment variables are server-only and no production secrets appear in repository history, client bundles, logs, or screenshots.

## Validation evidence

The consolidated pre-audit branch completed a successful GitHub Actions run on `aca21cf1cb0fd46a9f1229db24d404860b4422cc`, including unit/API tests, the production dependency audit gate with its single documented upstream exception chain, admin API tests, server/security syntax checks, and browser JavaScript syntax checks. The latest workflow change only updated this review documentation; it does not change application code.

CI success demonstrates that the automated suite passed; it does not certify security, live integrations, Vercel deployment, or production readiness.
