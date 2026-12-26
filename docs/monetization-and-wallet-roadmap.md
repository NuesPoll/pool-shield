# Pool Shield monetization and wallet roadmap

## Product principle

Pool Shield is a non-custodial Solana liquidity intelligence product. Revenue must come from clearly disclosed software services, never from hidden deductions from a user's LP position or access to their private keys.

## Revenue model

### Free discovery tier
- Public token scanner and basic pool intelligence.
- Learning content and transparent methodology.
- No account or wallet connection required for basic research.
- Clear limits on automated refreshes and expensive analysis, disclosed before use.

### Pro research subscription
- Higher scan and refresh allowances.
- Watchlists, saved research and alerts.
- Deeper liquidity and pool-history analysis where data coverage supports it.
- Exportable reports and portfolio monitoring.
- Subscription status enforced server-side; the browser must never grant itself paid entitlements.

### Project and professional plans
- Higher-volume API access with documented rate limits.
- Team workspaces and role-based access.
- Embeddable risk/research reports and monitoring alerts.
- Service-level commitments only where operationally measurable.

### Enterprise / API
- Metered API plans, usage reporting, keys with scopes and rotation, and support agreements.
- Rate limits and usage accounting enforced at the server/API gateway.
- Never expose provider RPC credentials to customers or browser code.

## Pricing discipline

Do not invent prices before measuring unit economics. Establish:
1. Cost per scan and per refresh, including RPC, third-party data, AI, storage, bandwidth and abuse.
2. Typical and high-percentile usage per customer.
3. Payment processing, tax, refunds and support costs.
4. A gross-margin target approved by the product owner.

Then publish simple monthly and annual tiers with explicit limits, overage rules and cancellation terms. Keep the free tier sustainable with caching, quotas and abuse controls.

## Payments and entitlement safety

- Start with a hosted card/subscription provider for recurring billing where supported; use a separate verified payment integration for local payment methods.
- If adding Solana USDC payments, use a dedicated payment-intent flow: unique reference, expected mint, recipient, amount, expiry, confirmed transaction status and idempotent settlement.
- Verify payment server-side against trusted chain/RPC data; never trust a browser success callback or user-supplied transaction status.
- Do not mark a payment paid from an unconfirmed transaction. Handle duplicate webhooks and duplicate signatures idempotently.
- Keep payment records, refunds, chargebacks and entitlement changes auditable.
- Never ask users for seed phrases or private keys. Never silently transfer user assets.
- Fees are Pool Shield software/service fees, not protocol LP fees. Display amount, recipient, timing and refund terms before payment.

## Wallet and identity boundaries

- Basic scanning and reading public pool data should remain usable without an account or wallet.
- Wallet connection is optional and must be initiated by the user.
- Connection alone is not a signature, payment, transaction approval or proof of identity.
- If wallet-based sign-in is introduced, use a server-issued, single-use, short-lived nonce; ask the wallet to sign a clearly worded message; verify the signature server-side; bind the session to the verified public key; expire and revoke sessions safely.
- Never request a transaction signature for login. Message signing and transaction signing are separate consent events.
- Any future transaction feature must show the exact transaction intent, recipient, asset, amount and network; simulate/validate where possible; require a fresh explicit wallet approval; and never custody keys.
- Do not store wallet connection as proof of a user's legal identity.

## Release gates

Before accepting real payments:
- Legal entity, jurisdiction, tax, consumer disclosures and sanctions/AML obligations reviewed for target markets.
- Payment provider and webhook signatures verified.
- Refund, cancellation, dispute and support processes tested.
- Pricing, quotas, entitlement enforcement and abuse limits tested.
- Security review of payment routes and reconciliation completed.

Before enabling wallet sign-in:
- Nonce replay, expiry, origin/domain binding, signature verification and session revocation tests pass.
- Wallet adapter compatibility and mobile deep-link flows tested.
- UI clearly distinguishes connected, authenticated, message-signed and transaction-approved states.

## Current implementation status

The current public privacy statement says Pool Shield has no accounts and no wallet connection. The current README says the product does not hold private keys or sign transactions. Therefore wallet connection, wallet-based sign-in and transaction signing are not complete product features today. The admin login is a separate control-plane identity flow and is not the customer wallet login.

No live payment collection or subscription entitlement system should be represented as active until a payment provider, server-side reconciliation, entitlement storage and end-to-end tests are configured.
