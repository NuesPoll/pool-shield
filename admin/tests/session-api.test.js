"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSessionHandler } = require("../api/session");

function response() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function makeVerifier(principal) {
  let calls = 0;
  return {
    get calls() { return calls; },
    async verify() { calls++; return principal; }
  };
}

test("admin session verification is rate limited by source IP", async () => {
  let limiterArgs;
  const verifier = makeVerifier({
    verified: true, subject: "admin-1", status: "active",
    roles: ["super_admin"], mfaVerified: true
  });
  const handler = createSessionHandler({
    verifier,
    checkSharedRateLimit: async options => { limiterArgs = options; return false; }
  });
  const res = response();
  await handler({
    method: "GET",
    headers: { authorization: "Bearer valid.token.value" },
    socket: { remoteAddress: "203.0.113.10" }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.authenticated, true);
  assert.equal(limiterArgs.namespace, "admin-session");
  assert.equal(limiterArgs.identifier, "203.0.113.10");
  assert.equal(limiterArgs.limit, 20);
  assert.equal(limiterArgs.windowMs, 60000);
  assert.equal(verifier.calls, 1);
});

test("admin session stops before token verification when rate limit is exceeded", async () => {
  const verifier = makeVerifier({
    verified: true, subject: "admin-1", status: "active",
    roles: ["super_admin"], mfaVerified: true
  });
  const handler = createSessionHandler({
    verifier,
    checkSharedRateLimit: async () => true
  });
  const res = response();
  await handler({
    method: "GET",
    headers: { authorization: "Bearer valid.token.value" },
    socket: { remoteAddress: "203.0.113.10" }
  }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["Retry-After"], "60");
  assert.equal(verifier.calls, 0);
});

test("admin session fails closed if shared rate limiting is missing or unavailable", async () => {
  for (const checkSharedRateLimit of [
    async () => null,
    async () => { throw new Error("redis unavailable"); }
  ]) {
    const verifier = makeVerifier({
      verified: true, subject: "admin-1", status: "active",
      roles: ["super_admin"], mfaVerified: true
    });
    const handler = createSessionHandler({ verifier, checkSharedRateLimit });
    const res = response();
    await handler({
      method: "GET",
      headers: { authorization: "Bearer valid.token.value" },
      socket: { remoteAddress: "203.0.113.10" }
    }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(verifier.calls, 0);
  }
});

test("admin session rejects missing tokens and unverified MFA", async () => {
  const verifier = makeVerifier({
    verified: true, subject: "admin-1", status: "active",
    roles: ["super_admin"], mfaVerified: false
  });
  const handler = createSessionHandler({
    verifier,
    checkSharedRateLimit: async () => false
  });
  const missing = response();
  await handler({ method: "GET", headers: {}, socket: { remoteAddress: "203.0.113.10" } }, missing);
  assert.equal(missing.statusCode, 401);

  const noMfa = response();
  await handler({
    method: "GET",
    headers: { authorization: "Bearer valid.token.value" },
    socket: { remoteAddress: "203.0.113.10" }
  }, noMfa);
  assert.equal(noMfa.statusCode, 403);
  assert.equal(verifier.calls, 1);
});

test("admin session remains GET-only", async () => {
  const handler = createSessionHandler({
    verifier: makeVerifier({ verified: true, subject: "admin-1", status: "active", roles: ["super_admin"], mfaVerified: true }),
    checkSharedRateLimit: async () => false
  });
  const res = response();
  await handler({ method: "POST", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET");
});
