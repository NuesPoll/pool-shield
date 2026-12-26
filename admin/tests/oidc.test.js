"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createOidcVerifier, bearerToken } = require("../lib/admin/oidc");
const { createAdminGuard } = require("../lib/admin/route-guard");

const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
const now = 1900000000;
function token(claimOverrides = {}, key = pair.privateKey) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-key" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss: "https://identity.example/",
    aud: "pool-shield-admin",
    sub: "admin-user-1",
    exp: now + 300,
    iat: now,
    roles: ["super_admin"],
    account_status: "active",
    acr: "urn:pool-shield:mfa",
    ...claimOverrides
  })).toString("base64url");
  const input = header + "." + claims;
  return input + "." + crypto.sign("RSA-SHA256", Buffer.from(input), key).toString("base64url");
}

(async () => {
  let keyFetches = 0;
  const verifier = createOidcVerifier({
    issuer: "https://identity.example/",
    audience: "pool-shield-admin",
    jwksUrl: "https://identity.example/.well-known/jwks.json",
    mfaAcr: "urn:pool-shield:mfa",
    now: () => now,
    fetchImpl: async () => {
      keyFetches++;
      return { ok: true, json: async () => ({ keys: [jwk] }) };
    }
  });
  const principal = await verifier.verify(token());
  assert.equal(principal.verified, true);
  assert.equal(principal.subject, "admin-user-1");
  assert.equal(principal.mfaVerified, true);
  assert.deepEqual(principal.roles, ["super_admin"]);
  assert.equal(keyFetches, 1);
  await verifier.verify(token());
  assert.equal(keyFetches, 1);

  await assert.rejects(() => verifier.verify(token({ exp: now - 1 })), /expired or not yet valid/);
  await assert.rejects(() => verifier.verify(token({ iat: now - 901, exp: now + 300 })), /expired or not yet valid/);
  assert.equal((await verifier.verify(token({ iat: now, exp: now + 3600 }))).subject, "admin-user-1");
  await assert.rejects(() => verifier.verify(token({ iat: now, exp: now + 3601 })), /expired or not yet valid/);
  await assert.rejects(() => verifier.verify(token({ iat: undefined })), /expired or not yet valid/);
  await assert.rejects(() => verifier.verify(token({ aud: "other-app" })), /issuer or audience/);
  await assert.rejects(() => verifier.verify(token({ roles: [] })), /roles/);
  await assert.rejects(() => verifier.verify(token({ account_status: "disabled" })), /not active/);
  await assert.rejects(() => verifier.verify(token({ account_status: undefined })), /not active/);
  await assert.rejects(() => verifier.verify(token({ aud: ["pool-shield-admin", "other-app"] })), /issuer or audience/);
  assert.equal((await verifier.verify(token({ aud: ["pool-shield-admin", "other-app"], azp: "pool-shield-admin" }))).subject, "admin-user-1");
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  await assert.rejects(() => verifier.verify(token({}, other.privateKey)), /signature/);
  assert.equal(bearerToken({ headers: { authorization: "Bearer " + token() } }), token());
  assert.equal(bearerToken({ headers: { authorization: "Basic abc" } }), null);

  const guard = createAdminGuard(verifier);
  const makeResponse = () => ({
    headers: {}, statusCode: 200, body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  });
  const denied = makeResponse();
  const missing = await guard({ headers: {} }, denied, "platform:read");
  assert.equal(missing, null);
  assert.equal(denied.statusCode, 401);

  const allowed = makeResponse();
  const verified = await guard({ headers: { authorization: "Bearer " + token() } }, allowed, "billing:manage");
  assert.equal(verified.subject, "admin-user-1");
  assert.equal(allowed.body, null);

  const noMfaToken = token({ acr: "urn:pool-shield:single-factor" });
  for (const permission of ["billing:manage", "audit:read", "platform:read"]) {
    const mfaDenied = makeResponse();
    await guard({ headers: { authorization: "Bearer " + noMfaToken } }, mfaDenied, permission);
    assert.equal(mfaDenied.statusCode, 403);
    assert.equal(mfaDenied.body.code, "mfa_required");
  }
  const mfaReadAllowed = makeResponse();
  const mfaReader = await guard({ headers: { authorization: "Bearer " + token() } }, mfaReadAllowed, "audit:read");
  assert.equal(mfaReader.subject, "admin-user-1");

  assert.throws(() => createOidcVerifier({
    issuer: "https://identity.example/",
    audience: "pool-shield-admin",
    jwksUrl: "https://attacker.example/.well-known/jwks.json"
  }), /issuer origin/);
  assert.throws(() => createOidcVerifier({
    issuer: "http://identity.example/",
    audience: "pool-shield-admin",
    jwksUrl: "http://identity.example/.well-known/jwks.json"
  }), /HTTPS URL/);
  const duplicateKidVerifier = createOidcVerifier({
    issuer: "https://identity.example/",
    audience: "pool-shield-admin",
    jwksUrl: "https://identity.example/.well-known/jwks.json",
    now: () => now,
    fetchImpl: async () => ({ ok: true, json: async () => ({ keys: [jwk, jwk] }) })
  });
  await assert.rejects(() => duplicateKidVerifier.verify(token()), /duplicate signing key identifiers/);

  const ecPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const ecJwk = { ...ecPair.publicKey.export({ format: "jwk" }), kid: "ec-key", alg: "ES256", use: "sig" };
  const ecHeader = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "ec-key" })).toString("base64url");
  const ecClaims = Buffer.from(JSON.stringify({
    iss: "https://supabase.example/auth/v1",
    aud: "authenticated",
    sub: "supabase-admin",
    exp: now + 300,
    iat: now,
    app_metadata: { roles: ["security_admin"], account_status: "active" },
    aal: "aal2"
  })).toString("base64url");
  const ecInput = ecHeader + "." + ecClaims;
  const ecToken = ecInput + "." + crypto.sign("sha256", Buffer.from(ecInput), {
    key: ecPair.privateKey, dsaEncoding: "ieee-p1363"
  }).toString("base64url");
  const ecVerifier = createOidcVerifier({
    issuer: "https://supabase.example/auth/v1",
    audience: "authenticated",
    jwksUrl: "https://supabase.example/auth/v1/.well-known/jwks.json",
    roleClaim: "app_metadata.roles",
    accountStatusClaim: "app_metadata.account_status",
    mfaClaim: "aal",
    mfaValue: "aal2",
    now: () => now,
    fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify({ keys: [ecJwk] }) })
  });
  const ecPrincipal = await ecVerifier.verify(ecToken);
  assert.equal(ecPrincipal.subject, "supabase-admin");
  assert.equal(ecPrincipal.mfaVerified, true);

  console.log("Admin OIDC and route-guard checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
