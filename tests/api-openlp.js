"use strict";

const assert = require("node:assert/strict");
const handler = require("../api/openlp/pools");

const ADDRESS = "So11111111111111111111111111111111111111112";

function response() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

async function invoke(query = {}, method = "GET") {
  const res = response();
  await handler({ method, query, headers: {}, socket: { remoteAddress: "127.0.0.1" } }, res);
  return res;
}

(async () => {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    process.stdout.write("PASS " + name + "\n");
  }

  await test("rejects non-GET methods", async () => {
    const res = await invoke({}, "POST");
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.Allow, "GET");
  });

  await test("rejects malformed pool addresses before network access", async () => {
    const originalFetch = global.fetch;
    let called = false;
    global.fetch = async () => { called = true; throw new Error("must not call"); };
    try {
      const res = await invoke({ address: "not-an-address" });
      assert.equal(res.statusCode, 400);
      assert.equal(called, false);
    } finally { global.fetch = originalFetch; }
  });

  await test("returns pool list and sets safe cache/security headers", async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ data: [{ address: ADDRESS }], total: 1, current_page: 1, page_size: 20 })
    });
    try {
      const res = await invoke({});
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.headers["X-Content-Type-Options"], "nosniff");
      assert.match(res.headers["Cache-Control"], /s-maxage=15/);
    } finally { global.fetch = originalFetch; }
  });


  await test("history route forwards only documented OHLCV parameters", async () => {
    const originalFetch = global.fetch;
    let requested;
    global.fetch = async (url) => {
      requested = url;
      return { ok: true, json: async () => ({ data: [{ timestamp: 100, close: 2 }] }) };
    };
    try {
      const res = await invoke({ address: ADDRESS, view: "ohlcv", resolution: "1h", from: "100", to: "200", extra: "ignored" });
      assert.equal(res.statusCode, 200);
      assert.match(requested, /resolution=1h/);
      assert.match(requested, /from=100/);
      assert.match(requested, /to=200/);
      assert.doesNotMatch(requested, /extra/);
    } finally { global.fetch = originalFetch; }
  });

  await test("rejects unknown views and views without an address", async () => {
    assert.equal((await invoke({ view: "admin" })).statusCode, 400);
    assert.equal((await invoke({ address: ADDRESS, view: "admin" })).statusCode, 400);
  });

  await test("rate limiter blocks requests after its configured budget", async () => {
    const { isRateLimited, resetRateLimit } = handler._test;
    resetRateLimit();
    for (let i = 0; i < 60; i++) assert.equal(isRateLimited("test-ip", 1000), false);
    assert.equal(isRateLimited("test-ip", 1000), true);
    assert.equal(isRateLimited("test-ip", 61_001), false);
    resetRateLimit();
  });


  await test("rejects repeated query parameters before upstream access", async () => {
    const originalFetch = global.fetch;
    let called = false;
    global.fetch = async () => { called = true; throw new Error("must not call"); };
    try {
      const res = await invoke({ page: ["1", "2"] });
      assert.equal(res.statusCode, 400);
      assert.match(res.body.error, /page/);
      assert.equal(called, false);
    } finally { global.fetch = originalFetch; }
  });

  await test("rejects oversized pool pages before upstream access", async () => {
    const originalFetch = global.fetch;
    let called = false;
    global.fetch = async () => { called = true; throw new Error("must not call"); };
    try {
      const res = await invoke({ pageSize: "101" });
      assert.equal(res.statusCode, 400);
      assert.equal(called, false);
    } finally { global.fetch = originalFetch; }
  });


  await test("exposes read-only protocol metrics", async () => {
    const originalFetch = global.fetch;
    global.fetch = async (url) => {
      assert.match(url, /\/stats\/protocol_metrics$/);
      return { ok: true, json: async () => ({ data: { tvl: 123 } }) };
    };
    try {
      const res = await invoke({ view: "protocol-metrics" });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.data.tvl, 123);
      assert.equal(res.body.source, "meteora_dlmm_data_api");
    } finally { global.fetch = originalFetch; }
  });

  await test("exposes paginated pool groups and validates group identifiers", async () => {
    const originalFetch = global.fetch;
    global.fetch = async (url) => {
      assert.match(url, /\/pools\/groups\?page=1&page_size=10$/);
      return { ok: true, json: async () => ({ data: [{ pair: "SOL_USDC" }] }) };
    };
    try {
      const res = await invoke({ view: "groups", page: "1", pageSize: "10" });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.data.length, 1);
    } finally { global.fetch = originalFetch; }
    assert.equal((await invoke({ view: "group" })).statusCode, 400);
    assert.equal((await invoke({ view: "group", group: "bad pair" })).statusCode, 400);
  });

  await test("rejects repeated group query parameters and unknown views", async () => {
    assert.equal((await invoke({ group: ["a", "b"] })).statusCode, 400);
    assert.equal((await invoke({ view: "unknown" })).statusCode, 400);
  });

  process.stdout.write("\n" + passed + " OpenLP API tests passed.\n");
})().catch((error) => {
  process.stderr.write(error.stack + "\n");
  process.exitCode = 1;
});
