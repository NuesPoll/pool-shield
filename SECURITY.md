# Security policy

## Scope
This repository contains the public Pool Shield scanner and the OpenLP research/admin application. The admin deployment is intended to be protected by Vercel Authentication. The public deployment must not expose administrative routes or privileged controls.

## Reporting
Do not publish exploit details or secrets in public issues. Report suspected vulnerabilities privately to the repository owner through GitHub's private vulnerability reporting where available.

## Security invariants
- No private wallet keys or signing authority in the scanner, data adapters, analytics, or browser bundle.
- No transaction execution until a separately reviewed signer boundary, simulation, policy checks, and explicit human approval exist.
- Treat token, pool, RPC, and third-party API responses as untrusted input.
- Unknown or incomplete observations must remain unknown; never convert missing evidence into a safe verdict.
- Do not log credentials, tokens, private keys, raw authorization headers, or full user-submitted secrets.
- All privileged API routes must enforce authentication and authorization server-side; hiding UI controls is not authorization.
- Keep production changes behind reviewed pull requests and passing CI.

## Known limitations to close before production
- Per-instance in-memory rate limits are best-effort only. Configure a shared quota store or edge-level rate limiting before public high-volume use.
- Meteora pool list and historical responses require schema validation against live fixtures.
- Holder analysis is sampled from the largest token accounts and is not a complete ownership census.
- Liquidity lock status depends on third-party evidence until independently verified on-chain.
- Admin UI is an operational overview only; it does not yet expose authenticated write operations or wallet controls.
- Security headers and SSO do not replace application-level authorization for future APIs.
