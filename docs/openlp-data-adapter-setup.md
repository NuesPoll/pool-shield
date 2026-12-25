# OpenLP data adapter configuration

The public Pool Explorer uses Meteora's read-only Data API for pool discovery and historical endpoints. The active-bin window endpoint uses the official Meteora DLMM SDK against Solana RPC.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `SOLANA_CLUSTER=mainnet-beta` for mainnet pools (or `devnet` for devnet pools).
3. Set `SOLANA_RPC_URL` to an HTTPS RPC endpoint from your provider.
4. Run `npm install`, then `npm test`, then `npm start`.

## Vercel setup

On the **pool-shield-lautech** project, add both variables in Project Settings → Environment Variables. Apply them to the environments where you intend to test the endpoint. Redeploy after saving.

- `SOLANA_CLUSTER`: `mainnet-beta` or `devnet`.
- `SOLANA_RPC_URL`: provider HTTPS endpoint.

Do not use a `NEXT_PUBLIC_` prefix. Do not put the endpoint in source files, client-side configuration, browser storage, query strings, or logs. Keep the provider key private and rotate it if it is exposed.

## Endpoint

`GET /api/openlp/bin-window?address=<POOL_ADDRESS>&leftBins=<N>&rightBins=<N>`

The handler rejects invalid addresses, repeated query parameters, non-integer bin counts, zero-width windows and windows above the configured per-side bound. It is read-only and does not construct or sign transactions.

The returned bin window is deliberately marked incomplete. It is not total pool TVL and does not represent every initialized bin array. USD valuation is not inferred; it requires independently sourced, fresh prices with timestamps and a maximum-age policy.

If the environment is missing or invalid, the endpoint fails closed with HTTP 503. Do not weaken this behavior by silently falling back to a public RPC endpoint.
