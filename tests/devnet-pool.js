"use strict";
const assert = require("node:assert/strict");
const { fetchDevnetPoolSnapshot } = require("../lib/openlp/devnet-pool");
const apiModule = require("../api/openlp/devnet-pool");
(async () => {
  let createArgs, activeBinCalls = 0;
  const fakePool = {
    tokenX: { mint: { address: "TokenXMint", data: { decimals: 6 } } },
    tokenY: { mint: { address: "TokenYMint", data: { decimals: 9 } } },
    lbPair: { binStep: 25 },
    getActiveBin: async () => { activeBinCalls++; return { binId: 123, price: 1.2345 }; }
  };
  const sdk = { default: { create: async (...args) => { createArgs = args; return fakePool; } } };
  const web3 = {
    Connection: class { constructor(url, config) { this.url = url; this.config = config; }
      async getGenesisHash() { return "EtWTRABZaYq6iMfeYKouRu166VU2xqa1"; } },
    PublicKey: class { constructor(value) { this.value = value; } }
  };
  const poolAddress = "So11111111111111111111111111111111111111112";
  const snapshot = await fetchDevnetPoolSnapshot({ poolAddress, cluster: "devnet", sdk, web3, env: {} });
  assert.equal(snapshot.cluster, "devnet"); assert.equal(snapshot.readOnly, true);
  assert.equal(snapshot.poolAddress, poolAddress); assert.equal(snapshot.tokenXMint, "TokenXMint");
  assert.equal(snapshot.tokenYMint, "TokenYMint"); assert.equal(snapshot.tokenXDecimals, 6);
  assert.equal(snapshot.tokenYDecimals, 9); assert.equal(snapshot.binStep, "25");
  assert.deepEqual(snapshot.activeBin, { binId: 123, price: "1.2345" });
  assert.equal(createArgs[1].value, poolAddress); assert.equal(createArgs[2].cluster, "devnet");
  assert.equal(activeBinCalls, 1);
  await assert.rejects(fetchDevnetPoolSnapshot({ poolAddress, cluster: "mainnet-beta", sdk, web3, env: {} }), /restricted to Solana Devnet/);
  const wrongNetwork = { Connection: class { async getGenesisHash() { return "wrong-genesis"; } }, PublicKey: web3.PublicKey };
  await assert.rejects(fetchDevnetPoolSnapshot({ poolAddress, cluster: "devnet", sdk, web3: wrongNetwork, env: {} }), /not connected to Solana Devnet/);
  const handler = apiModule.createHandler({ fetchSnapshot: async ({ poolAddress, cluster }) => ({ poolAddress, cluster, readOnly: true }), checkSharedRateLimit: async () => false });
  const res = { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v;}, status(c){this.statusCode=c;return this;}, json(v){this.body=v;return this;} };
  await handler({ method: "POST", query: {} }, res); assert.equal(res.statusCode, 405);
  await handler({ method: "GET", query: { address: ["bad"] }, socket: {} }, res); assert.equal(res.statusCode, 400);
  await handler({ method: "GET", query: { address: poolAddress }, socket: {} }, res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.cluster, "devnet");
  console.log("Devnet Meteora pool snapshot and API tests passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
