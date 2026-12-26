"use strict";

const assert = require("node:assert/strict");
const { fetchDlmmBinWindow, resolveRpcUrl, resolveRpcConfig, resolveCluster } = require("../lib/openlp/dlmm-client");
const meteoraSdk = require("@meteora-ag/dlmm");
const solanaWeb3 = require("@solana/web3.js");
const DLMM = meteoraSdk.default || meteoraSdk;
assert.equal(typeof DLMM.create, "function");
assert.equal(typeof solanaWeb3.Connection, "function");
assert.equal(typeof solanaWeb3.PublicKey, "function");

(async () => {
  assert.throws(() => resolveRpcUrl("http://localhost:8899"), /HTTPS/);
  assert.throws(() => resolveRpcUrl("https://user:secret@example.com"), /credentials/);
  assert.equal(resolveRpcUrl("https://rpc.example.com"), "https://rpc.example.com/");
  assert.deepEqual(resolveRpcConfig({}, { RPC_URL: "https://legacy.example" }), { primaryRpcUrl: "https://legacy.example/", fallbackRpcUrl: null });
  assert.deepEqual(resolveRpcConfig({}, { HELIUS_RPC_URL: "https://helius.example", ALCHEMY_RPC_URL: "https://alchemy.example" }), { primaryRpcUrl: "https://helius.example/", fallbackRpcUrl: "https://alchemy.example/" });
  assert.deepEqual(resolveRpcConfig({}, { ALCHEMY_RPC_URL: "https://alchemy.example" }), { primaryRpcUrl: "https://alchemy.example/", fallbackRpcUrl: null });
  assert.equal(resolveCluster({}, {}), "mainnet-beta");
  assert.equal(resolveCluster({}, { SOLANA_CLUSTER: "devnet" }), "devnet");
  assert.throws(() => resolveCluster({}, { SOLANA_CLUSTER: "testnet" }), /mainnet-beta or devnet/);

  let created;
  let createCalls = 0;
  let rpcUrlUsed;
  let connectionConfig;
  let connectionCreated = 0;
  let publicKeyCreated = 0;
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
  const web3 = {
    Connection: class {
      constructor(url, config) { rpcUrlUsed = url; connectionConfig = config; connectionCreated++; }
    },
    PublicKey: class {
      constructor(value) { this.value = value; publicKeyCreated++; }
    }
  };
  const result = await fetchDlmmBinWindow({
    poolAddress: "So11111111111111111111111111111111111111112",
    rpcUrl: "https://rpc.example.com",
    leftBins: 0,
    rightBins: 0,
    cluster: "mainnet-beta",
    sdk,
    web3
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
    web3
  });
  assert.equal(valid.readOnly, true);
  assert.equal(valid.tokenXDecimals, 6);
  assert.equal(valid.tokenYDecimals, 9);
  assert.equal(valid.bins[0].xAmount, 1);
  assert.equal(valid.coverage.complete, false);
  assert.equal(createCalls, 1);
  assert.equal(rpcUrlUsed, "https://rpc.example.com/");
  assert.equal(created.address.value, "So11111111111111111111111111111111111111112");
  assert.equal(connectionCreated, 1);
  assert.equal(typeof connectionConfig.fetch, "function");
  assert.equal(connectionConfig.commitment, "confirmed");
  assert.equal(valid.rpcFailoverEnabled, false);
  assert.equal(publicKeyCreated, 1);
  assert.equal(created.options.cluster, "mainnet-beta");

  const withFallback = await fetchDlmmBinWindow({
    poolAddress: "So11111111111111111111111111111111111111112",
    rpcUrl: "https://rpc.example.com",
    fallbackRpcUrl: "https://fallback.example.com",
    leftBins: 1,
    rightBins: 1,
    cluster: "mainnet-beta",
    sdk,
    web3
  });
  assert.equal(withFallback.rpcFailoverEnabled, true);
  console.log("DLMM client integration checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
