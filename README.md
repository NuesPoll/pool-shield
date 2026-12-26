# Pool Shield

Pool Shield is a non-custodial Solana liquidity intelligence and token-risk research product. It analyzes public on-chain and third-party market evidence. It does not hold wallet private keys, sign transactions or guarantee token safety.

## Applications

- **Public application:** token scanner, pool explorer, liquidity observations and educational risk evidence.
- **Admin control plane:** a separate Vercel project protected by Vercel SSO. It is read-only until identity, database and audited mutation integrations are provisioned.

## Local development

Requires Node.js 22.

```sh
npm install
npm test
node tests/api.js
node server.js
```

Open http://localhost:3000. Live integration tests are available through `node tests/live.js` and may consume RPC quota.

## Public deployment configuration

Set server-only variables in the public `pool-shield-lautech` Vercel project:

- Primary RPC: `HELIUS_RPC_URL`, then `SOLANA_RPC_URL`, then legacy `RPC_URL`.
- Optional read-only fallback: `ALCHEMY_RPC_URL`.
- Optional explicit cluster: `SOLANA_CLUSTER=mainnet-beta` (the DLMM read path defaults to mainnet; use `devnet` only for a devnet environment).
- Shared API quota: `KV_REST_API_URL` and `KV_REST_API_TOKEN`, or the corresponding Upstash REST variables.
- Firebase and reCAPTCHA configuration for AI explanations and App Check.

Never expose RPC, Redis, Gemini or service credentials in browser code or logs. See [shared API rate limits](docs/shared-api-rate-limits.md) and the [public data-plane security review](docs/public-data-plane-security-review.md).

## Admin deployment configuration

The private `pool-shield` Vercel project must retain `admin/` as its Root Directory and Vercel SSO protection enabled.

The admin code includes a provider-agnostic OIDC verifier, a read-only `GET /api/session` endpoint, deny-by-default RBAC, PostgreSQL audit persistence and an atomic audited-mutation helper. These are code foundations; a live identity provider and managed PostgreSQL database still need to be configured before privileged operations can be enabled.

See:
- [Admin identity integration](docs/admin-identity-integration.md)
- [Admin control-plane security review](docs/admin-control-plane-security-review.md)
- [Durable audit storage](docs/durable-admin-audit.md)
- [Product architecture](docs/pool-shield-product-architecture.md)

## Product and security boundaries

- Public scan results are evidence snapshots, not guarantees.
- Holder coverage is limited to available account data.
- Third-party liquidity-lock information is attributed and not independently verified.
- RPC failover is read-only and process-local, not a distributed circuit breaker.
- Shared API quotas use Redis fixed windows.
- No wallet private keys or signing authority are collected.
- No admin mutation route should be enabled until OIDC and the audited PostgreSQL transaction wrapper are enforced.

## External security review

See the [external audit handoff](docs/external-audit-handoff.md) for the exact review scope, current deployment limitations, reproducible checks and release gates.

## Release and audit checklist

1. All GitHub Actions checks pass.
2. Public preview is deployed and scanner, pool explorer, active-bin and AI journeys are smoke-tested on mobile and desktop.
3. Helius/Alchemy failover and Redis quota behavior are verified in preview.
4. Admin identity provider is configured; MFA and role claims are tested.
5. PostgreSQL migration is applied and audit-chain integrity is verified.
6. Every privileged route is guarded and every database mutation is audited atomically.
7. Production deployment is verified and rollback remains available.
