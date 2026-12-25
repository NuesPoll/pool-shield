"use strict";

const assert = require("node:assert/strict");
const { fetchDlmmBinWindow, resolveRpcUrl } = require("../lib/openlp/dlmm-client");
const meteoraSdk = require("@meteora-ag/dlmm");
const solanaKit = require("@solana/kit");
const DLMM = meteoraSdk.default || meteoraSdk;
assert.equal(typeof DLMM.create, "function");
assert.equal(typeof solanaKit.createSolanaRpc, "function");
assert.equal(typeof solanaKit.address, "function");

(async () => {
  assert.throws(() => resolveRpcUrl("http://localhost:8899"), /HTTPS/);
  assert.throws(() => resolveRpcUrl("https://user:secret@example.com"), /credentials/);
  assert.equal(resolveRpcUrl("https://rpc.example.com"), "https://rpc.example.com/");

  let created;
  let createCalls = 0;
  let rpcUrlUsed;
  const fakePool = {
    tokenX: { mint: { address: "TokenX", data: { decimals: 6 } } },
    tokenY: { mint: { address: "TokenY", data: { decimals: 9 } } },
    getBinsAroundActiveBin: async (left, right) => ({
      activeBin: 42,
      bins: [{ binId: 42, xAmount: 1_000_000n, yAmount: 2_000_000_000n, price: "1", pricePerToken: "1" }]
    })
  };
  const sdk = { default: { create: async (rpc, address, options) => {
    createCalls++;
    created = { rpc, address, options };
    return fakePool;
  } } };
  const kit = {
    createSolanaRpc: url => { rpcUrlUsed = url; return { transport: "read-only-rpc" }; },
    address: value => "validated:" + value
  };
  const result = await fetchDlmmBinWindow({
    poolAddress: "So11111111111111111111111111111111111111112",
    rpcUrl: "https://rpc.example.com",
    leftBins: 0,
    rightBins: 0,
    cluster: "mainnet-beta",
    sdk,
    kit
  }).then(() => { throw new Error("zero-width window must be rejected"); }, error => error);
  assert.match(result.message, /non-empty active-bin window/);
  assert.equal(createCalls, 0);
  assert.equal(rpcUrlUsed, undefined);

  const valid = await fetchDlmmBinWindow({
    poolAddress: "So11111111111111111111111111111111111111112",
    rpcUrl: "https://rpc.example.com",
    leftBins: 1,
    rightBins: 1,
    cluster: "mainnet-beta",
    sdk,
    kit
  });
  assert.equal(valid.readOnly, true);
  assert.equal(valid.tokenXDecimals, 6);
  assert.equal(valid.tokenYDecimals, 9);
  assert.equal(valid.bins[0].xAmount, 1);
  assert.equal(valid.coverage.complete, false);
  assert.equal(createCalls, 1);
  assert.equal(rpcUrlUsed, "https://rpc.example.com/");
  assert.equal(created.address, "validated:So11111111111111111111111111111111111111112");
  assert.equal(created.options.cluster, "mainnet-beta");
  console.log("DLMM client integration checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
