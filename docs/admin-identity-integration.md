# Pool Shield admin identity integration

## Security model

The admin deployment remains protected by Vercel Deployment Protection. That protection is a perimeter control; it is not the application's authorization system.

Admin API handlers must also verify a signed Supabase Auth access token and enforce a permission on every request. The reusable implementation is:

- `lib/admin/oidc.js`: RS256/ES256 JWT verification against an HTTPS JWKS endpoint on the exact configured issuer origin, strict `typ: JWT`, duplicate JWKS key-ID rejection, RSA keys of at least 2048 bits, P-256-only ES256, exact issuer/audience validation, mandatory issued-at and expiry checks, 15-minute maximum token age, one-hour maximum token lifetime, subject validation, bounded JWKS caching and key-rotation refresh.
- `lib/admin/route-guard.js`: bearer-token authentication followed by deny-by-default RBAC and MFA policy in `lib/admin/authorization.js`.
- `tests/admin-oidc.js`: cryptographic verification, expiry, audience, signature, role, bearer-token, MFA, cross-origin JWKS rejection and duplicate key-ID regression checks.

The guard deliberately accepts no identity, role, or MFA values from request bodies or arbitrary headers. Supabase roles and account status must be stored in server-managed `app_metadata`, never user-editable `user_metadata`. The verifier supports nested claim paths.

## Selected provider: Supabase Camel Fence

The selected Supabase project is `supabase-camel-fence` (`chmcffyffulijnsgcnzd`).

The following values are derived from its verified project URL and Supabase JWT conventions. Configure them in the **admin Vercel project only**:

| Variable | Value |
|---|---|
| `ADMIN_OIDC_ISSUER` | `https://chmcffyffulijnsgcnzd.supabase.co/auth/v1` |
| `ADMIN_OIDC_AUDIENCE` | `authenticated` |
| `ADMIN_OIDC_JWKS_URL` | `https://chmcffyffulijnsgcnzd.supabase.co/auth/v1/.well-known/jwks.json` |
| `ADMIN_OIDC_ROLE_CLAIM` | `app_metadata.roles` |
| `ADMIN_OIDC_ACCOUNT_STATUS_CLAIM` | `app_metadata.account_status` |
| `ADMIN_OIDC_ACTIVE_VALUE` | `active` |
| `ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS` | `900` |
| `ADMIN_OIDC_MFA_CLAIM` | `aal` |
| `ADMIN_OIDC_MFA_VALUE` | `aal2` |

Before relying on this configuration, verify that the project's Auth signing key is asymmetric (RS256 or ES256) and that the JWKS endpoint publishes the matching public key. The verifier intentionally rejects HS256. Do not switch to a weaker verifier to accommodate an unsuitable signing configuration.

## Supabase Auth configuration required

Complete these settings in the Supabase dashboard for Camel Fence:

1. Disable public sign-ups. Admin accounts must be provisioned by an authorized project administrator.
2. Keep the Supabase access-token lifetime at or below 3,600 seconds. The verifier separately enforces a 900-second maximum token age, so the browser must refresh an older access token before retrying an authenticated request.
3. Enable and require MFA for all administrative accounts. Sensitive permissions require `aal2`.
4. Provision only named administrators. Set server-managed `app_metadata` values such as:
   - `roles: ["super_admin"]` for the platform administrator (use only the minimum required role).
   - `account_status: "active"`.
5. Never put roles, account status, or authorization flags in `user_metadata`.
6. Test a normal user, a disabled account, a missing-role account, and an MFA-not-complete session. All must be denied by the admin API.

Do not grant administrative roles to an account until its owner and recovery process have been verified. The admin UI must not offer self-service role escalation.

## Required server-only configuration

Configure the values above in the **admin Vercel project only**. Also configure a server-side database connection for the audit store using a dedicated least-privilege database role. Do not expose a database URL, secret key, service-role key, or signing secret to browser code or public environment variables.

The audit store is already deployed in Camel Fence. The admin application database connection is not yet wired; no privileged mutation endpoint is enabled. The browser password/TOTP flow is implemented, but live sign-in and MFA verification remain outstanding.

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
  mfaValue: process.env.ADMIN_OIDC_MFA_VALUE,
  maxTokenAgeSec: Number(process.env.ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS || 900)
});
const requireAdminPermission = createAdminGuard(verifier);
```

Every privileged API handler must call the guard with its narrow permission before reading or mutating protected data. Sensitive permissions require the configured MFA assurance. Missing or invalid configuration must fail closed.

## Provider integration gate

Before production:

1. Verify the actual JWT signing algorithm and JWKS response for Camel Fence.
2. Configure the Auth settings and provision the first administrator out-of-band.
3. Implement a browser login/session flow that does not place refresh tokens in localStorage. Prefer secure, HttpOnly, SameSite cookies with CSRF/origin protection, or a reviewed Supabase SSR integration.
4. Wire the bounded PostgreSQL connection pool to the deployed audit table using a least-privilege server-only database role.
5. Use the guard in every admin API handler; add a route inventory test that fails when a handler is unguarded. Run `npm run test:db --prefix admin` from the repository root after configuring the Preview-only `ADMIN_DATABASE_URL`; it verifies the restricted role, append-only permissions and hash chain while writing one clearly labeled smoke-test event.
6. Test key rotation, disabled/revoked accounts, session expiry, MFA enforcement, direct API access, audit append failure and transaction rollback.
7. Keep Vercel Deployment Protection enabled as a second perimeter layer.

No admin mutation API is enabled. Do not create one without the guard and durable audit transaction wrapper.

## Admin session endpoint

The admin deployment exposes `GET /api/session`. It accepts a bearer access token from the configured identity provider, verifies it, checks `platform:read`, and returns only the authenticated subject, assigned roles and MFA assurance state. It is read-only and does not issue tokens or enable privileged mutations. The browser identity client must obtain the provider token and send it in the `Authorization: Bearer` header.
