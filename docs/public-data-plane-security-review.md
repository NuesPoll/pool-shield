# Public data-plane security review guide

## Scope

This guide covers the public read-only endpoints:

- `GET /api/scan`
- `GET /api/openlp/pools`
- `GET /api/openlp/bin-window`

These routes expose public Solana/Meteora market data. They do not sign transactions, hold wallet keys, or move user funds.

## Controls implemented

- GET-only method enforcement and bounded query validation.
- Per-runtime request caps plus shared Redis fixed-window quotas when Vercel KV/Upstash credentials are configured.
- Client identifiers are SHA-256 hashed before being used as shared Redis keys.
- Shared quota service errors fail closed rather than silently bypassing the distributed quota.
- Server-side Solana RPC endpoints require HTTPS and reject embedded credentials/fragments.
- The RPC transport allowlists read methods and rejects transaction submission, request batches and other writes.
- RPC failover is limited to transport/provider availability failures; application-level method/parameter errors do not trigger a provider switch.
- Provider error details and endpoint credentials are not returned to browser clients.
- Security headers and a restrictive Content Security Policy are configured in `vercel.json`.

## Server-side configuration

The public Vercel project currently has KV REST environment-variable entries for production and preview. The current code recognizes:

- `KV_REST_API_URL` and `KV_REST_API_TOKEN`
- or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`

Solana RPC selection order:

1. `HELIUS_RPC_URL`
2. `SOLANA_RPC_URL`
3. Legacy `RPC_URL`
4. `ALCHEMY_RPC_URL` when no other primary is configured

When both primary and Alchemy endpoints exist, Alchemy is the fallback. Set `SOLANA_CLUSTER=devnet` only for a devnet deployment; the read-only DLMM path defaults to mainnet.

Never expose these values in browser bundles or logs.

## Verification

Run `npm test`. CI also runs server and browser JavaScript syntax checks. The regression suite covers method restrictions, provider failover, endpoint validation, input validation, API rate limits and RPC adapter behavior.

Before production approval, the auditor should additionally verify:

1. KV credentials are valid and the distributed quota returns HTTP 429 at the configured threshold.
2. A preview deployment can read active-bin data with the configured RPC provider.
3. Helius failure switches to Alchemy when both are configured.
4. Invalid or unsupported RPC methods are rejected without provider fallback.
5. Logs do not contain RPC URLs, provider credentials, raw request payloads or user secrets.

## Known limitations

- RPC cooldown/health state is process-local, not a distributed circuit breaker.
- Shared API quotas use a fixed-window counter and can permit a boundary burst.
- Runtime smoke tests of the new commit remain outstanding until Vercel allows a fresh preview deployment.
- The public read APIs are not wallet-authenticated; they only expose public chain and market data.
