"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createPoolsHandler, normalizePool, readBoundedBody, resolvePublicPoolsUrl } = require("../api/pools");

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("pool normalization keeps only bounded display fields and handles nested 24h metrics", () => {
  const pool = normalizePool({
    address: "11111111111111111111111111111111",
    name: "SOL / USDC",
    symbol: "SOL-USDC",
    liquidity: "125000",
    volume: { "24h": "25000", "7d": "90000" },
    fees: { "24h": 125, "7d": 600 },
    secret: "must not be forwarded"
  });
  assert.deepEqual(pool, {
    address: "11111111111111111111111111111111",
    name: "SOL / USDC",
    symbol: "SOL-USDC",
    liquidityUsd: 125000,
    volume24hUsd: 25000,
    fees24hUsd: 125
  });
  assert.equal(normalizePool({ address: "not-an-address", name: "x".repeat(121) }).address, null);
  assert.equal(normalizePool({ address: "not-an-address", name: "x".repeat(121) }).name, "Meteora DLMM pool");
});

test("pool registry requires pools:read and normalizes the trusted public API response", async () => {
  let fetchedUrl = null;
  const handler = createPoolsHandler({
    env: { PUBLIC_POOL_API_ORIGIN: "https://pool-shield-lautech.vercel.app" },
    requirePermission: async (_req, _res, permission) => {
      assert.equal(permission, "pools:read");
      return { subject: "verified-admin" };
    },
    fetchImpl: async url => {
      fetchedUrl = url;
      return {
        ok: true,
        headers: { get: () => "200" },
        text: async () => JSON.stringify({
          total: 200,
          observedAt: "2026-12-26T01:00:00.000Z",
          data: [{ address: "11111111111111111111111111111111", name: "SOL / USDC", volume: { "24h": 1234 } }]
        })
      };
    }
  });
  const res = response();
  await handler({ method: "GET", url: "/api/pools", headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.match(fetchedUrl, /^https:\/\/pool-shield-lautech\.vercel\.app\/api\/openlp\/pools\?/);
  assert.equal(res.body.total, 200);
  assert.equal(res.body.data[0].volume24hUsd, 1234);
  assert.equal(res.body.data[0].fees24hUsd, null);
  assert.equal(res.headers["Cache-Control"], "no-store");
});

test("pool registry does not contact upstream when permission is denied", async () => {
  let touched = false;
  const handler = createPoolsHandler({
    requirePermission: async (_req, res) => { res.status(403).json({ error: "Permission denied." }); return null; },
    fetchImpl: async () => { touched = true; throw new Error("must not fetch"); }
  });
  const res = response();
  await handler({ method: "GET", url: "/api/pools", headers: {} }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(touched, false);
});

test("pool registry rejects writes, caller query strings, and upstream failures", async () => {
  const handler = createPoolsHandler({
    requirePermission: async () => ({ subject: "verified-admin" }),
    fetchImpl: async () => ({ ok: false, headers: { get: () => null }, text: async () => "Not found" })
  });
  const post = response();
  await handler({ method: "POST", url: "/api/pools", headers: {} }, post);
  assert.equal(post.statusCode, 405);
  assert.equal(post.headers.Allow, "GET");

  const query = response();
  await handler({ method: "GET", url: "/api/pools?url=https://attacker.invalid", headers: {} }, query);
  assert.equal(query.statusCode, 400);

  const unavailable = response();
  await handler({ method: "GET", url: "/api/pools", headers: {} }, unavailable);
  assert.equal(unavailable.statusCode, 503);
  assert.doesNotMatch(JSON.stringify(unavailable.body), /Not found/);
});

test("pool proxy bounds streamed upstream response bodies", async () => {
  let cancelled = false;
  const chunks = [Buffer.from("1234"), Buffer.from("5678")];
  let index = 0;
  const response = {
    body: {
      getReader() {
        return {
          async read() {
            if (index >= chunks.length) return { done: true };
            return { done: false, value: chunks[index++] };
          },
          async cancel() { cancelled = true; },
          releaseLock() {}
        };
      }
    }
  };
  await assert.rejects(() => readBoundedBody(response, 6), /too large/);
  assert.equal(cancelled, true);
});


test("public pool API origin is explicit, project-scoped, and rejects unsafe URLs", () => {
  assert.equal(
    resolvePublicPoolsUrl({ PUBLIC_POOL_API_ORIGIN: "https://pool-shield-lautech-preview.vercel.app" }),
    "https://pool-shield-lautech-preview.vercel.app/api/openlp/pools?page=1&pageSize=25&sortBy=volume"
  );
  for (const origin of [
    undefined,
    "http://pool-shield-lautech.vercel.app",
    "https://attacker.example",
    "https://pool-shield-lautech.vercel.app.evil.example",
    "https://user:pass@pool-shield-lautech.vercel.app",
    "https://pool-shield-lautech.vercel.app/path",
    "https://pool-shield-lautech.vercel.app?next=https://attacker.example"
  ]) {
    assert.throws(() => resolvePublicPoolsUrl({ PUBLIC_POOL_API_ORIGIN: origin }));
  }
});
