# Solana SDK compatibility decision

**Reviewed:** 26 December 2026  
**Decision:** Keep the current read-only Meteora adapter on the pinned web3.js v1 API for this release. Do not force a web3.js v3 migration into the pre-audit hardening branch.

## Current integration contract

The root application pins:

- `@meteora-ag/dlmm@1.9.17`
- `@solana/web3.js@1.99.0`

The current adapter constructs a `Connection` with the application's bounded, failover-aware fetch implementation and passes a `PublicKey` to `DLMM.create`. This is the v1-style interface documented by the published Meteora DLMM 1.9.17 package README and current getting-started guide.

Sources checked on 26 December 2026:

- Meteora package: https://www.npmjs.com/package/@meteora-ag/dlmm
- Meteora SDK getting started: https://github.com/MeteoraAg/docs/blob/main/developer-guides/dlmm/typescript-sdk/getting-started.mdx
- Solana web3.js repository: https://github.com/solana-foundation/solana-web3.js
- Solana v1-to-v3 migration guidance: https://solana-foundation.github.io/solana-web3.js/

## Why this is not a one-line dependency update

Solana web3.js v1.x is in maintenance mode and receives critical fixes only. The v3 line changes several API contracts, including asynchronous keypair/transaction operations and the use of `bigint` and `Uint8Array` in places where v1 code expects synchronous values, `number`, or `Buffer`.

The official Solana documentation also warns that `@solana/spl-token` currently depends on legacy web3.js and does not run on v3. The replacement token program packages are not drop-in substitutes for every existing client.

Meteora's current published DLMM package documentation still instructs consumers to install and pass `@solana/web3.js` and initializes a pool with `DLMM.create(connection, publicKey)`. A separate SDK repository README has begun documenting a Kit-based interface, but the published npm package's installation and API contract must be treated as authoritative for this deployed dependency until a compatible release is verified.

## Migration gate

Do not migrate this application until all of the following are true:

1. A published, stable Meteora DLMM release explicitly supports the intended v3 or Kit interface.
2. The migration plan covers RPC failover, connection injection, address validation, commitment semantics, bigint/byte conversions, and all existing read-only bin snapshot behavior.
3. Unit tests cover the current adapter contract and the migrated contract with deterministic fixtures.
4. Integration tests pass against devnet or a controlled local validator without signing or submitting transactions.
5. The full root and admin CI suites, dependency audit, and a separate review of transitive dependency changes pass.
6. The migration is isolated in its own pull request and can be reverted without affecting admin authentication, audit storage, or billing primitives.

Until then, keep the current version pinned, monitor critical security advisories, and treat the v1 maintenance status as an explicit release risk for the external auditor.
