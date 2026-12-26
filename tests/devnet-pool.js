"use strict";
const assert = require("node:assert/strict");
const { fetchDevnetPoolSnapshot, quoteDevnetPosition } = require("../lib/openlp/devnet-pool");
const quoteApiModule = require("../api/openlp/devnet-position-quote");
const apiModule = require("../api/openlp/devnet-pool");
(async () => {
  let createArgs, activeBinCalls = 0;
  const fakePool = {
    tokenX: { mint: { address: "TokenXMint", data: { decimals: 6 } } },
    tokenY: { mint: { address: "TokenYMint", data: { decimals: 9 } } },
    lbPair: { binStep: 25 },
    quoteCreatePosition: async () => ({ positionCount: 1, positionCost: 41899840, positionReallocCost: 0.0025, bitmapExtensionCost: 0, binArraysCount: 1, binArrayCost: 52141120, transactionCount: 1 }),
    getActiveBin: async () => { activeBinCalls++; return { binId: 123, price: 1.2345 }; }
  };
  const sdk = { default: { create: async (...args) => { createArgs = args; return fakePool; } }, StrategyType: { Spot: "spot", Curve: "curve", BidAsk: "bidask" } };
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
  const positionQuote = await quoteDevnetPosition({ poolAddress, minBinId: 120, maxBinId: 126, strategy: "Spot", cluster: "devnet", sdk, web3, env: {} });
  assert.equal(positionQuote.readOnly, true);
  assert.equal(positionQuote.transactionCreated, false);
  assert.ok(Math.abs(positionQuote.estimatedRentSol - 0.09654096) < 1e-12, "rent total should match the expected SOL conversion");
  assert.deepEqual(positionQuote.costBreakdownSol, { positionCreation: 0.04189984, positionReallocation: 0.0025, bitmapExtension: 0, binArrays: 0.05214112 });
  const validQuoteCreatePosition = fakePool.quoteCreatePosition;
  fakePool.quoteCreatePosition = async () => ({ ...await validQuoteCreatePosition(), positionCost: 1.5 });
  await assert.rejects(quoteDevnetPosition({ poolAddress, minBinId: 120, maxBinId: 126, strategy: "Spot", cluster: "devnet", sdk, web3, env: {} }), /unsafe integer/);
  fakePool.quoteCreatePosition = async () => ({ ...await validQuoteCreatePosition(), positionReallocCost: 0.0000000006 });
  await assert.rejects(quoteDevnetPosition({ poolAddress, minBinId: 120, maxBinId: 126, strategy: "Spot", cluster: "devnet", sdk, web3, env: {} }), /invalid position reallocation/);
  fakePool.quoteCreatePosition = validQuoteCreatePosition;
  await assert.rejects(quoteDevnetPosition({ poolAddress, minBinId: 0, maxBinId: 999, strategy: "Spot", cluster: "devnet", sdk, web3, env: {} }), /no wider than 350 bins/);
  await assert.rejects(fetchDevnetPoolSnapshot({ poolAddress, cluster: "mainnet-beta", sdk, web3, env: {} }), /restricted to Solana Devnet/);
  const wrongNetwork = { Connection: class { async getGenesisHash() { return "wrong-genesis"; } }, PublicKey: web3.PublicKey };
  await assert.rejects(fetchDevnetPoolSnapshot({ poolAddress, cluster: "devnet", sdk, web3: wrongNetwork, env: {} }), /not connected to Solana Devnet/);
  const handler = apiModule.createHandler({ fetchSnapshot: async ({ poolAddress, cluster }) => ({ poolAddress, cluster, readOnly: true }), checkSharedRateLimit: async () => false });
  const res = { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v;}, status(c){this.statusCode=c;return this;}, json(v){this.body=v;return this;} };
  await handler({ method: "POST", query: {} }, res); assert.equal(res.statusCode, 405);
  await handler({ method: "GET", query: { address: ["bad"] }, socket: {} }, res); assert.equal(res.statusCode, 400);
  await handler({ method: "GET", query: { address: poolAddress }, socket: {} }, res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.cluster, "devnet");
  const quoteHandler = quoteApiModule.createHandler({ quote: async () => ({ cluster: "devnet", readOnly: true, transactionCreated: false }), checkSharedRateLimit: async () => false });
  const quoteRes = { statusCode: 200, setHeader() {}, status(c){this.statusCode=c;return this;}, json(v){this.body=v;return this;} };
  await quoteHandler({ method: "GET", query: { address: poolAddress, minBinId: "1", maxBinId: "2", strategy: "Spot" }, socket: {} }, quoteRes);
  assert.equal(quoteRes.statusCode, 200);
  assert.equal(quoteRes.body.transactionCreated, false);
  console.log("Devnet Meteora pool snapshot and position quote tests passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
