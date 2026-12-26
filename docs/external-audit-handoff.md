# External Security and Product Audit Handoff

## Review target

- Repository: `NuesPoll/pool-shield`
- Branch: `feature/devnet-lp-execution`
- Latest security-code review commit: `4bfe618c80bcbf3c85fee8ca832c03dd7d4369ae`
- CI: GitHub Actions run 916 completed successfully on that commit (unit/API tests, dependency audit, admin API tests, server/security syntax and browser JavaScript syntax all passed).
- Earlier audit-rate-limit code commit: `40a62f55ffa1fa094aab1ab07f171b3f56c89fba`; follow-up documentation commit: `987d1df9fcced3b3769c04ecc13183b206f7dd86`.
- Audit endpoint protection: shared Upstash/KV rate limiting is required; 30 reads per verified admin subject per 60 seconds. The endpoint fails closed with HTTP 503 if the shared limiter is not configured or unavailable, and returns HTTP 429 when exceeded.
- Session endpoint protection: shared Upstash/KV rate limiting is required; 20 verification requests per source IP per 60 seconds. It also fails closed if the limiter is not configured or unavailable.
- MFA: every protected admin permission, including read-only access and audit reads, now requires a verified MFA claim. The public bootstrap configuration endpoint remains available to initiate sign-in.
- Deployment: the latest commits are not yet deployed. Both Vercel checks currently fail because the Vercel account has reached its build-rate limit. Do not treat an older Preview URL as containing this review commit.

The code commit above is the latest security-policy change covered by CI run 916. Documentation-only commits may follow it; confirm the branch HEAD before basing a final report on it.

## Product scope

Pool Shield is a non-custodial Solana liquidity intelligence and token-risk research product. The public application provides scanning, pool discovery, market observations and LP strategy research. The separate admin application is a protected operational control plane.

The product must not claim that it guarantees token safety, pool safety, liquidity permanence, profitability or universal protocol coverage. Coverage means pools indexed by supported and validated adapters.

## Current transaction boundary — critical

The Devnet LP workflow is a transaction-preparation and simulation path only:

- It is restricted to the canonical Solana Devnet cluster and verifies the Devnet genesis hash.
- It builds and partially signs with a temporary position keypair for simulation.
- It does not request wallet approval, broadcast a transaction, deposit funds or execute a withdrawal.
- Responses must continue to distinguish simulation success from transaction execution.
- Mainnet transaction signing and broadcast must remain disabled during this review.
- No private wallet keys or seed phrases should ever enter Pool Shield.

A successful simulation is not evidence that a real deposit will succeed. The quote excludes token deposits, token-account rent and final network fees. A real funded Devnet pool and wallet test remains outstanding.

## Suggested audit scope

### 1. Public application and data plane
- Validate input bounds, HTTP method restrictions, rate limiting and abuse controls.
- Test RPC URL validation, HTTPS requirements, credential redaction and read-method allowlisting.
- Test Helius-primary / Alchemy-fallback behavior and ensure application errors do not trigger unsafe fallback.
- Validate third-party pool/token response schema handling, stale-data labeling and unknown-risk semantics.
- Check XSS, injection, CSP, security headers, CORS, caching and error-message disclosure.
- Confirm no RPC, Redis, AI-provider or other server secrets are exposed to browser bundles or logs.

### 2. LP Devnet workflow
- Independently verify cluster/genesis-hash enforcement.
- Test malformed pool addresses, mint decimals, amount bounds, integer conversion and u64 limits.
- Inspect temporary keypair lifecycle and transaction construction.
- Verify simulation failures are surfaced accurately and no path can broadcast.
- Confirm rate limits and wallet/pool changes invalidate stale quotes and simulations.
- Do not enable signing or mainnet execution as part of audit remediation without a separate written approval.

### 3. Admin control plane
- Verify Vercel SSO is enabled as a perimeter layer and is not mistaken for application authorization.
- Verify OIDC issuer, audience, JWKS signature, expiry, account status, role claims and MFA assurance.
- Verify deny-by-default RBAC and direct API access restrictions.
- Verify PostgreSQL least-privilege role, forced RLS, append-only audit triggers and hash-chain verification.
- Test that audited mutations roll back when audit persistence fails.
- Confirm no privileged mutation route is enabled before all identity/database gates are live.

### 4. Billing and revenue
- Review invoice matching, finalized Solana USDC transfer verification, webhook signature verification, idempotency and ledger balancing.
- Confirm Pool Shield service charges are distinct from LP trading fees and protocol fees.
- No real fee collection, treasury signing or admin-initiated wallet transfer is enabled by this handoff.

### 5. Product/UI
- Review the refreshed navy/teal visual system, light/dark themes, mobile-first LP discovery, pool result hierarchy and share action.
- Confirm accessibility, keyboard navigation, focus states, contrast, responsive layouts and loading/error/empty states.
- The latest UI commit is not deployed yet, so visual browser verification against the latest code is pending until a fresh Preview is available.

## Current known blockers and limitations

1. Latest UI changes are not live because Vercel build-rate limits blocked deployment.
2. Reown/WalletConnect availability was previously reported as under maintenance; injected Phantom/Solflare connection remains optional and read-only.
3. A real Devnet pool plus funded Devnet wallet test has not been completed.
4. AI explanation availability and reCAPTCHA/App Check domain configuration were previously reported as unresolved; verify current state separately.
5. Admin OIDC/JWKS signing configuration, live browser sign-in/MFA, `ADMIN_DATABASE_URL` Preview connectivity, and the shared Upstash/KV rate-limit environment variables still require live verification. The admin API rate limits fail closed until shared Upstash/KV credentials are configured; verify these before enabling protected admin access.
6. Supabase is currently on the Free plan, where leaked-password protection is not available as a configurable dashboard feature. Do not treat this as a user configuration failure or require a paid upgrade for continued development. Compensating controls: enforce a strong minimum password length and available password requirements; keep MFA mandatory for all protected admin permissions; monitor authentication abuse. Reassess leaked-password protection before production if the project plan changes. The live audit-table check on 2026-12-26 reconfirmed forced RLS, restricted writer privileges (SELECT/INSERT only), no `anon`/`authenticated` SELECT access, and two audit-table triggers.
7. RPC health/cooldown state is process-local; it is not a distributed circuit breaker.
8. Pool/holder/liquidity-lock observations have coverage limitations and must not be presented as complete or independently verified unless proven.

## Reproducible checks

From repository root, using Node.js 22:

```sh
npm ci
npm ci --prefix admin
npm test
node tests/api.js
npm test --prefix admin
```

CI also runs production dependency audits, admin API tests, server/security syntax checks and browser JavaScript syntax checks.

GitHub Actions run 916 passed on code commit `4bfe618c80bcbf3c85fee8ca832c03dd7d4369ae`. Re-run all checks on the exact final review SHA if further code changes are made.

## Review deliverables requested

Please provide:
- Severity-ranked findings with affected file/route and reproducible steps.
- Exploitability and impact, including preconditions.
- Evidence and proof-of-concept tests where safe.
- Recommended fixes and regression tests.
- Explicit distinction between verified controls, code-only foundations and untested deployment assumptions.
- A release recommendation: block, conditional approval or approve for the stated read-only/Devnet-simulation scope only.

Do not certify mainnet LP execution, custody, payment settlement or privileged admin mutations: those capabilities are not enabled and require separate implementation and review.
