"use strict";
const assert = require("node:assert/strict");
const { simulateDevnetPosition, toRawAmount } = require("../lib/openlp/devnet-position");
const apiModule = require("../api/openlp/devnet-position-simulation");

(async () => {
  assert.equal(toRawAmount("1.25", 6, "X"), "1250000");
  assert.equal(toRawAmount("0.000000001", 9, "Y"), "1");
  assert.throws(() => toRawAmount("1e3", 6, "X"), /plain decimal/);
  assert.throws(() => toRawAmount("1.1234567", 6, "X"), /decimal places/);

  let captured, sendAttempts = 0, simulationOptions, serializedBytes = Uint8Array.from([1, 2, 3]);
  const fakeTx = {
    partialSign(keypair) { this.positionSigner = keypair; },
    compileMessage() { return {}; },
    serialize(options) { assert.equal(options.requireAllSignatures, false); return serializedBytes; }
  };
  const fakePool = {
    tokenX: { mint: { data: { decimals: 6 } } },
    tokenY: { mint: { data: { decimals: 9 } } },
    getActiveBin: async () => ({ binId: 100 }),
    initializePositionAndAddLiquidityByStrategy: async args => { captured = args; return fakeTx; }
  };
  const sdk = { default: { create: async () => fakePool }, StrategyType: { Spot: "spot", Curve: "curve", BidAsk: "bidask" } };
  class PublicKey {
    constructor(value) { if (typeof value !== "string" || value.length < 32) throw new Error("bad key"); this.value = value; }
    toBase58() { return this.value; }
  }
  const web3 = {
    PublicKey,
    Keypair: { generate: () => ({ publicKey: new PublicKey("11111111111111111111111111111111") }) },
    Connection: class {
      async getGenesisHash() { return "EtWTRABZaYq6iMfeYKouRu166VU2xqa1"; }
      async getLatestBlockhash() { return { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 999 }; }
      async simulateTransaction(_transaction, options) { simulationOptions = options; return { value: { err: null, unitsConsumed: 120000 } }; }
      async sendRawTransaction() { sendAttempts++; throw new Error("Broadcast must never happen during simulation."); }
      async getFeeForMessage() { return { value: 5000 }; }
    }
  };
  class BN { constructor(value) { this.value = String(value); } }
  const poolAddress = "So11111111111111111111111111111111111111112";
  const result = await simulateDevnetPosition({
    poolAddress, userAddress: poolAddress, amountX: "1.25", amountY: "0.000000001",
    minBinId: 90, maxBinId: 110, strategy: "Spot", cluster: "devnet",
    sdk, web3, BN, env: {}
  });
  assert.equal(result.simulationPassed, true);
  assert.equal(result.transactionSent, false);
  assert.equal(result.walletMustApprove, true);
  assert.equal(result.amountXBaseUnits, "1250000");
  assert.equal(result.amountYBaseUnits, "1");
  assert.equal(result.computeUnitsConsumed, 120000);
  assert.equal(result.feeLamports, 5000);
  assert.equal(result.transactionBase64, "AQID");
  assert.equal(result.transactionCreated, true);
  assert.equal(result.transactionSent, false);
  assert.equal(simulationOptions.sigVerify, false);
  assert.equal(simulationOptions.replaceRecentBlockhash, true);
  assert.equal(sendAttempts, 0, "simulation must never broadcast a transaction");
  assert.equal(captured.totalXAmount.value, "1250000");
  assert.equal(captured.totalYAmount.value, "1");
  assert.ok(fakeTx.positionSigner);

  serializedBytes = new Uint8Array(1233);
  await assert.rejects(simulateDevnetPosition({
    poolAddress, userAddress: poolAddress, amountX: "1.25", amountY: "0.000000001",
    minBinId: 90, maxBinId: 110, strategy: "Spot", cluster: "devnet",
    sdk, web3, BN, env: {}
  }), /1,232-byte packet limit/);
  serializedBytes = Uint8Array.from([1, 2, 3]);

  let apiOptions;
  const api = apiModule.createHandler({
    simulate: async options => { apiOptions = options; return { cluster: "devnet", simulationPassed: true, transactionSent: false }; },
    checkSharedRateLimit: async () => false
  });
  const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await api({ method: "GET", body: {} }, res);
  assert.equal(res.statusCode, 405);
  res.statusCode = 200;
  await api({ method: "POST", body: { address: poolAddress, userAddress: poolAddress, amountX: "1", amountY: "0", minBinId: 1, maxBinId: 2, strategy: "Spot" }, socket: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.transactionSent, false);
  assert.equal(apiOptions.cluster, "devnet", "API must force Devnet regardless of client input");
  res.statusCode = 200;
  await api({ method: "POST", body: { address: poolAddress, userAddress: poolAddress, amountX: "1".repeat(41), amountY: "0", minBinId: 1, maxBinId: 2, strategy: "Spot" }, socket: {} }, res);
  assert.equal(res.statusCode, 400, "API must reject oversized amount strings before simulation");
  res.statusCode = 200;
  await api({ method: "POST", body: { address: poolAddress, userAddress: poolAddress, amountX: "1", amountY: "0", minBinId: 1, maxBinId: 400, strategy: "Spot" }, socket: {} }, res);
  assert.equal(res.statusCode, 400, "API must reject oversized bin ranges before simulation");
  console.log("Devnet LP simulation tests passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
