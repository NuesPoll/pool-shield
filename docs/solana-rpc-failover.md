# Solana RPC failover

Both the Pool Explorer active-bin endpoint and the token scanner use the shared read-only RPC transport.

## Provider order

- Primary: `HELIUS_RPC_URL`, then `SOLANA_RPC_URL`, then the existing legacy `RPC_URL`.
- Secondary: `ALCHEMY_RPC_URL` when it differs from the primary endpoint.
- If only `ALCHEMY_RPC_URL` is configured, it is used as the primary provider without being duplicated as its own fallback.
- If no provider is configured, the scanner retains its public Solana endpoint fallback and the DLMM active-bin endpoint fails closed.
- The DLMM endpoint defaults to `mainnet-beta`; set `SOLANA_CLUSTER=devnet` explicitly for a devnet environment.

All configured provider endpoints must use HTTPS and must not contain URL credentials or fragments. Configure keys only as server-side environment variables on the public Vercel project.

## Failure behavior

The transport fails over on network errors, timeouts, HTTP 429/5xx responses, and recognized provider-unhealthy JSON-RPC codes. Ordinary method/parameter errors do not trigger failover. Provider failures enter a bounded in-process cooldown. This is not a distributed circuit breaker or shared quota.

The web3 adapter rejects JSON-RPC batches and non-allowlisted methods. The client has no transaction submission method, signer, or wallet key access. Transaction submission must remain a separate design with signature-status checks before any retry.

## Operations

Monitor provider health through server-side telemetry before exposing health states in the admin console. Never log RPC URLs, API keys, bearer tokens, or raw provider error bodies. Configure both providers and test the failover path in a Vercel preview before enabling production traffic.
