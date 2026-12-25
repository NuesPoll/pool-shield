# Pool Shield

A read-only Solana token risk analysis tool with English and Nigerian Pidgin explanations. Pool Shield examines public blockchain and third-party market evidence. It does not execute transactions, request wallet credentials, or guarantee token safety.

## Run locally

Requires Node.js 22. Install the pinned dependencies with `npm install`.

```sh
node server.js
```

Open http://localhost:3000. The token scanner and OpenLP DLMM data adapter use server-side RPC configuration. For the DLMM adapter, set `SOLANA_CLUSTER` and `SOLANA_RPC_URL` as server-only environment variables. Never commit RPC URLs containing provider credentials, `rpc.txt`, or private credentials.

## AI explanations

Firebase AI Logic is configured to prefer on-device inference with cloud fallback. App Check and limited-use tokens protect cloud requests. AI explanations are optional and do not change deterministic scan results. Cloud processing may receive public scan evidence; do not enter private information. On-device execution depends on browser and device support and has not yet been verified in desktop testing.

## Deployment

Deploy to Vercel with `SOLANA_CLUSTER` and `SOLANA_RPC_URL` configured as server-side environment variables on the public `pool-shield-lautech` project. Configure Firebase and reCAPTCHA Enterprise for the deployment hostname. Keep App Check enforcement enabled. The private `pool-shield` project must retain `admin/` as its Root Directory and Vercel Authentication enabled.

Distributed rate limiting across scanner, pool explorer and active-bin APIs requires both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or the compatible Vercel KV variables) as server-side environment variables. Without them, APIs use bounded best-effort per-instance limits. If configured but unavailable, requests fail closed. Never expose these credentials to browser code. See docs/shared-api-rate-limits.md.

## Limitations

- Scanner findings are snapshots, not guarantees.
- Holder coverage is limited to available account data; program-controlled holdings are not proof of safety.
- Liquidity lock information is attributed to RugCheck and is not independently verified.
- External services may be unavailable or return incomplete data.
- AI can make mistakes; consult the underlying evidence.

## Tests

```sh
npm test
node tests/api.js
node --check public/app.js
node --input-type=module --check < public/ai.js
```

GitHub Actions runs these checks on pushes and pull requests. Live integration tests are available through node tests/live.js and may consume RPC quota.

## Release checklist

- Latest CI run passes.
- Preview scanner and AI explanation work on mobile.
- Desktop inference source and offline behavior are tested, or explicitly marked unverified.
- Review branch protection and required checks before merging.
- Verify production after release; retain the previous working deployment for rollback.


## Security review

See [the public data-plane security review guide](docs/public-data-plane-security-review.md) for endpoint controls, configuration and verification steps.
