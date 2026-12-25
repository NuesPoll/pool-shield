# Pool Shield admin identity integration

## Security model

The admin deployment remains protected by Vercel Deployment Protection. That protection is a perimeter control; it is not the application's authorization system.

Admin API handlers must also verify a signed OIDC access token and enforce a permission on every request. The reusable implementation is:

- `lib/admin/oidc.js`: RS256 JWT verification against an HTTPS JWKS endpoint, exact issuer/audience validation, expiry/not-before checks, subject validation, bounded JWKS caching and key rotation refresh.
- `lib/admin/route-guard.js`: bearer-token authentication followed by the deny-by-default RBAC and MFA policy in `lib/admin/authorization.js`.
- `tests/admin-oidc.js`: cryptographic verification, expiry, audience, signature, role, bearer-token and MFA regression checks.

The guard deliberately accepts no identity, role, or MFA values from request bodies or arbitrary headers. The OIDC provider must issue signed server-managed roles and an active-account claim (or configure exact dot-paths/values in the verifier), plus a signed MFA assurance claim. For Supabase Auth, roles and account status should be stored in server-managed `app_metadata`, not user-editable `user_metadata`; configure `app_metadata.roles` and `app_metadata.account_status`. For tokens with multiple audiences, `azp` must equal the configured API audience. RS256 and ES256 are supported.

## Required server-only configuration

Configure these values in the **admin Vercel project only**:

- `ADMIN_OIDC_ISSUER`: exact `iss` claim, including trailing slash if the provider uses one.
- `ADMIN_OIDC_AUDIENCE`: exact API audience.
- `ADMIN_OIDC_JWKS_URL`: provider's HTTPS JWKS endpoint.
- `ADMIN_OIDC_ROLE_CLAIM`: dot-path to the server-managed roles claim (default `roles`).
- `ADMIN_OIDC_ACCOUNT_STATUS_CLAIM`: dot-path to the server-managed account status claim (default `account_status`).
- `ADMIN_OIDC_ACTIVE_VALUE`: required active-account value (default `active`).
- `ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS`: maximum token age/lifetime in seconds (default `900`, permitted range `60`–`3600`).
- `ADMIN_OIDC_MFA_CLAIM`: dot-path to the MFA assurance claim (default `acr`).
- `ADMIN_OIDC_MFA_VALUE`: exact assurance value issued only after the required MFA ceremony (e.g. `aal2` for Supabase Auth).

Construct the verifier once in the admin server runtime:

```js
const { createOidcVerifier } = require("../lib/admin/oidc");
const { createAdminGuard } = require("../lib/admin/route-guard");

const verifier = createOidcVerifier({
  issuer: process.env.ADMIN_OIDC_ISSUER,
  audience: process.env.ADMIN_OIDC_AUDIENCE,
  jwksUrl: process.env.ADMIN_OIDC_JWKS_URL,
  roleClaim: process.env.ADMIN_OIDC_ROLE_CLAIM,
  accountStatusClaim: process.env.ADMIN_OIDC_ACCOUNT_STATUS_CLAIM,
  accountActiveValue: process.env.ADMIN_OIDC_ACTIVE_VALUE,
  mfaClaim: process.env.ADMIN_OIDC_MFA_CLAIM,
  mfaValue: process.env.ADMIN_OIDC_MFA_VALUE
});
const requireAdminPermission = createAdminGuard(verifier);
```

Every privileged API handler must call the guard with its narrow permission before reading or mutating protected data. Sensitive permissions require the configured MFA `acr`. A missing or invalid configuration must fail startup rather than bypass verification.

## Provider integration gate

This is a generic OIDC verifier, not a completed connection to a selected identity provider. Before production:

1. Select and configure the identity provider and ensure it issues short-lived signed access tokens for the admin API audience.
2. Configure role assignment and the MFA assurance claim in the provider.
3. Use the guard in every admin API handler; add a route inventory test that fails when a handler is unguarded.
4. Test key rotation, revoked/disabled accounts, session expiry, replay/revocation policy and direct API access.
5. Keep Vercel Deployment Protection enabled as a second perimeter layer.

No admin mutation API is enabled by this change. Do not create one without applying the guard and a durable audit sink.


## Admin session endpoint

The admin deployment exposes `GET /api/session`. It accepts a bearer access token from the configured identity provider, verifies it with the OIDC verifier, checks `platform:read`, and returns only the authenticated subject, assigned roles and MFA assurance state. It is read-only and does not issue tokens or enable privileged mutations. The browser identity client must obtain the provider token and send it in the `Authorization: Bearer` header.
