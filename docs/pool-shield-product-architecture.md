# Pool Shield Product and Platform Architecture

## Product decision

Pool Shield serves both liquidity providers and traders/researchers. It covers newly created and established pools across explicitly supported protocols. Its user capabilities progress from discovery and analysis to monitoring, strategy research and user-authorized liquidity management.

"All pools" means all pools indexed by supported and validated adapters; it is not a claim of universal protocol coverage.

## User access model

- Public analytics and pool discovery do not require registration.
- Optional accounts support persistent watchlists, preferences and alerts.
- Wallet connection is optional and is required only for wallet-specific portfolio and position features.
- Wallet connection proves control of a public address through a wallet challenge; it does not grant Pool Shield transaction authority.
- The user remains responsible for transaction review and signing.

## Product surfaces

### Public application

- Dashboard and market overview.
- Pool Explorer for new and established pools.
- Pool Intelligence and token research.
- Watchlists and alerts.
- Wallet portfolio and LP position monitoring.
- Strategy Lab for historical analysis and scenario simulation.
- User-authorized liquidity management in a later, separately reviewed phase.

### Admin application

The private `admin/` deployment is a separate platform control plane. It provides pool operations, risk and security investigation, revenue and billing operations, infrastructure visibility, protocol configuration, access control and audit history.

The admin UI is not an authorization boundary by itself. Every privileged operation must be protected by server-side authentication and role authorization.

## Shared service architecture

Public and admin applications consume shared backend services through distinct authorization policies:

1. Identity and access service.
2. Pool registry and protocol adapter layer.
3. Validated data ingestion and immutable observation history.
4. Analytics and risk assessment services.
5. Wallet-position read service.
6. Alert and notification service.
7. Billing, payment verification and revenue ledger.
8. Administrative audit service.

Adapters normalize protocol-specific pool, token, position, fee and bin data. Raw observations are retained with source, observation timestamp, schema version and quality/coverage metadata. Derived metrics retain calculation version and input provenance.

## Liquidity data semantics

Do not conflate:
- Total pool liquidity observed across the pool.
- Liquidity active around the current price.
- Liquidity attributable to one LP position.
- Fees attributable to a position versus fees collected by the platform.

For Meteora DLMM, bin-level distribution and observed coverage are first-class data. An inspected active-bin window is not a full initialized-bin-array census and must not be presented as total pool TVL.

## Revenue model

Pool Shield supports two payment rails for its own disclosed platform charges:

### Solana USDC
- User pays a platform invoice/quote in USDC on Solana.
- Payment intent records an immutable invoice ID, expected amount, mint, recipient and expiry.
- Server verifies the confirmed transaction, correct mint, recipient, amount, network and invoice uniqueness.
- A payment is not marked paid from a client callback alone.
- Confirmation depth/finality policy and idempotency prevent duplicate credit.
- Treasury/fee-recipient addresses are public configuration, not secrets; signing authority remains outside the admin browser.

### Conventional payments
- Subscriptions and API plans use an integrated payment provider.
- Server-created checkout sessions map to internal invoice IDs.
- Signed webhooks are verified server-side.
- Webhook events are idempotent and reconciled against provider settlement records.
- Refunds, disputes, failed payments and chargebacks have explicit ledger entries.

### Revenue accounting
- Maintain an append-only, double-entry-style ledger with immutable source references.
- Separate gross receipts, provider fees, refunds, disputes, taxes where applicable, settlement currency and net proceeds.
- Do not count unconfirmed on-chain transfers or un-settled provider authorizations as realized revenue.
- Reconcile on-chain transfers and provider settlements against internal invoices.
- Never silently deduct Pool Shield charges from an LP position.
- Pool trading fees belong to LPs according to protocol rules; protocol fees belong to the designated protocol recipient; Pool Shield revenue is only its separately disclosed service charge.

### Commercial products
- Free public analytics.
- Premium intelligence, research history and alert entitlements.
- Professional/API access with documented usage limits.
- Optional, disclosed transaction service fees only after user-authorized transaction flows are implemented and reviewed.

No pricing amount or percentage is assumed here. Pricing remains a business decision and must be explicitly configured and disclosed.

## Security and access control

- Public read-only routes are separate from admin routes.
- Admin identity is protected by Vercel Authentication at the deployment boundary and application-level server authorization for every privileged API.
- Roles follow least privilege: Super Admin, Security Admin, Operations Admin, Support Admin and Read-only Auditor.
- High-impact actions require re-authentication or approval where appropriate.
- Every privileged mutation records actor, role, action, target, timestamp, request ID, outcome and before/after metadata without logging secrets.
- Secrets and webhook signing keys are stored only in server-side environment variables or a managed secret store.
- No admin capability can access user seed phrases/private keys or sign transactions for users.
- Wallet signing is client-side and user-authorized; transaction simulation and clear fee previews precede signing.

## RPC resilience

- Helius is the primary Solana RPC provider.
- Alchemy is the configured fallback.
- Health checks use latency, error rate, timeout and rate-limit signals with hysteresis to avoid flapping.
- Read requests may fail over with bounded retries and backoff.
- Transaction submission timeouts require signature-status checks before any resubmission; never blindly submit a second transaction.
- Provider credentials remain server-only.

## Admin dashboard data policy

The admin UI must not invent metrics. Until a backend integration exists, display an explicit unavailable/not-connected state. Every live metric must include its source, observation time and freshness state. Financial metrics additionally require reconciliation status and currency denomination.

## Delivery sequence

1. Establish the public/admin product boundary and responsive admin control-plane shell.
2. Implement shared domain contracts, pool registry and validated protocol data.
3. Connect Helius-primary/Alchemy-fallback RPC infrastructure and observability.
4. Implement public discovery, intelligence, watchlists and alerts.
5. Implement admin server authorization, RBAC and durable audit trail.
6. Implement payment invoices, Solana USDC verification, conventional provider checkout/webhooks and revenue ledger.
7. Implement optional accounts and wallet-read portfolio/position monitoring.
8. Implement strategy simulation and risk reporting.
9. Add user-authorized transaction construction and signing only after independent security review.

## Explicit non-goals

- Custody of user funds or private keys.
- Admin-initiated transfers from user wallets.
- Treating pool trading fees as Pool Shield revenue.
- Claiming universal protocol or pool coverage without a validated indexer.
- Displaying estimated or stale values as verified live metrics.
- Treating a risk score as a guarantee of safety or performance.


## Implemented domain primitives on the admin feature branch

The current feature branch now includes:
- `lib/admin/authorization.js`: a deny-by-default RBAC policy for the documented roles, with MFA required for sensitive permissions. It accepts only a principal marked as verified by a future trusted authentication adapter; it does not authenticate request headers or browser claims.
- `lib/billing/ledger.js`: pure validation primitives for matching a server-observed finalized Solana USDC transfer to a pending invoice, balanced integer-unit journal entries, and constant-time HMAC-SHA256 verification over raw webhook bytes.
- Offline regression tests for the above modules, wired into `npm test` and CI syntax checks.

These are domain primitives, not complete production integrations. A trusted identity/token-verification adapter, persistent database constraints and transactions, RPC transaction parser, payment-provider-specific webhook adapters, durable invoice state machine, signature/event uniqueness constraints, reconciliation jobs and end-to-end tests are still required before money or admin mutations are enabled. The HMAC helper is only for providers whose documented scheme is HMAC-SHA256 over the exact raw body; each provider must have its own adapter and documented verification rules.


### Solana RPC read-client foundation

The feature branch also includes `lib/solana/rpc-client.js`, a read-only JSON-RPC client that:
- Selects Helius as primary (`HELIUS_RPC_URL`, with the existing `SOLANA_RPC_URL` compatibility fallback) and Alchemy as backup (`ALCHEMY_RPC_URL`).
- Validates configured endpoints as HTTPS and rejects URL-embedded credentials.
- Allows only an explicit read-method allowlist; transaction submission and other write methods are rejected.
- Fails over on transport errors, timeouts, HTTP rate limits/server errors and provider-health JSON-RPC codes, but does not fail over on ordinary method/parameter errors.
- Applies a per-instance provider cooldown and returns provider labels without exposing endpoint URLs.
- Sanitizes outage errors and avoids blind transaction resubmission by excluding transaction submission from this client entirely.

This is an isolated read transport foundation. It is not yet wired into the Meteora SDK connection adapter or the existing bin-window endpoint. Per-instance health state is not a distributed circuit breaker; production telemetry and integration tests remain necessary. Transaction submission requires a separate design with signature-status checks before any retry.
