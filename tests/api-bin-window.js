"use strict";

const assert = require("node:assert/strict");
const { createHandler } = require("../api/openlp/bin-window");

async function invoke(handler, query = {}, method = "GET", ip = "127.0.0.1") {
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await handler({ method, query, headers: {}, socket: { remoteAddress: ip } }, res);
  return res;
}

(async () => {
  let calls = 0;
  const handler = createHandler({
    fetchDlmmBinWindowImpl: async args => {
      calls++;
      return { poolAddress: args.poolAddress, left: args.leftBins, right: args.rightBins, coverage: { complete: false } };
    }
  });

  let res = await invoke(handler, {}, "POST");
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET");

  res = await invoke(handler, { address: ["a", "b"], leftBins: "1", rightBins: "1" });
  assert.equal(res.statusCode, 400);
  assert.equal(calls, 0);

  res = await invoke(handler, { address: "bad", leftBins: "1", rightBins: "1" });
  assert.equal(res.statusCode, 400);
  assert.equal(calls, 0);

  res = await invoke(handler, {
    address: "So11111111111111111111111111111111111111112",
    leftBins: "351",
    rightBins: "1"
  });
  assert.equal(res.statusCode, 400);
  assert.equal(calls, 0);

  res = await invoke(handler, {
    address: "So11111111111111111111111111111111111111112",
    leftBins: "0",
    rightBins: "0"
  });
  assert.equal(res.statusCode, 400);
  assert.equal(calls, 0);

  res = await invoke(handler, {
    address: "So11111111111111111111111111111111111111112",
    leftBins: "5",
    rightBins: "7"
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.left, 5);
  assert.equal(res.body.right, 7);
  assert.equal(res.body.coverage.complete, false);
  assert.equal(res.headers["Cache-Control"], "public, s-maxage=10, stale-while-revalidate=20");

  for (let i = 0; i < 20; i++) {
    const allowed = await invoke(handler, {
      address: "So11111111111111111111111111111111111111112",
      leftBins: "1",
      rightBins: "1"
    }, "GET", "127.0.0.2");
    assert.equal(allowed.statusCode, 200);
  }
  res = await invoke(handler, {
    address: "So11111111111111111111111111111111111111112",
    leftBins: "1",
    rightBins: "1"
  }, "GET", "127.0.0.2");
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["Retry-After"], "60");

  const sharedBlocked = createHandler({
    fetchDlmmBinWindowImpl: async () => { throw new Error("RPC must not be called when quota is exceeded"); },
    checkSharedRateLimitImpl: async args => {
      assert.equal(args.namespace, "bin-window");
      assert.equal(args.limit, 20);
      return true;
    }
  });
  res = await invoke(sharedBlocked, {
    address: "So11111111111111111111111111111111111111112",
    leftBins: "1",
    rightBins: "1"
  }, "GET", "127.0.0.9");
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["Retry-After"], "60");
  console.log("DLMM bin-window API checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
