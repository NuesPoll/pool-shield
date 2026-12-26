"use strict";

const assert = require("node:assert/strict");
const { createSessionHandler } = require("../admin/api/session");

function response() {
  return {
    headers: {}, statusCode: 200, body: null,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
function request(method = "GET", token = null) {
  return { method, headers: token ? { authorization: "Bearer " + token } : {} };
}

(async () => {
  const unconfigured = createSessionHandler({ env: {} });
  let res = response();
  await unconfigured(request(), res);
  assert.equal(res.statusCode, 503);

  const principal = {
    verified: true, subject: "admin-123", status: "active",
    roles: ["super_admin"], mfaVerified: true
  };
  const verifier = { verify: async token => {
    if (token !== "valid-access-token") throw new Error("invalid token details");
    return principal;
  } };
  const handler = createSessionHandler({ verifier, checkSharedRateLimit: async () => false });

  res = response();
  await handler(request("POST", "valid-access-token"), res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET");

  res = response();
  await handler(request(), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.headers["WWW-Authenticate"], "Bearer");

  res = response();
  await handler(request("GET", "bad-token"), res);
  assert.equal(res.statusCode, 401);
  assert.equal(JSON.stringify(res.body).includes("invalid token details"), false);

  res = response();
  await handler(request("GET", "valid-access-token"), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    authenticated: true,
    subject: "admin-123",
    roles: ["super_admin"],
    mfaVerified: true
  });
  assert.equal(res.headers["Cache-Control"], "no-store");

  const denied = createSessionHandler({
    verifier: { verify: async () => ({ ...principal, roles: ["unknown_role"] }) },
    checkSharedRateLimit: async () => false
  });
  res = response();
  await denied(request("GET", "valid-access-token"), res);
  assert.equal(res.statusCode, 403);
  console.log("Admin session API checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
