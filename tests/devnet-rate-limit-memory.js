"use strict";
const assert = require("node:assert/strict");
const simulationModule = require("../api/openlp/devnet-position-simulation");
const quoteModule = require("../api/openlp/devnet-position-quote");

function response() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

(async () => {
  const simulation = simulationModule.createHandler({
    simulate: async () => ({ cluster: "devnet", simulationPassed: true, transactionSent: false }),
    checkSharedRateLimit: async () => null
  });
  for (let i = 0; i < 2000; i++) {
    const res = response();
    await simulation({
      method: "POST",
      body: { address: "pool", userAddress: "wallet", amountX: "1", amountY: "0", minBinId: 1, maxBinId: 2, strategy: "Spot" },
      headers: {},
      socket: { remoteAddress: "sim-" + i }
    }, res);
    assert.equal(res.statusCode, 200);
  }
  const simulationOverflow = response();
  await simulation({
    method: "POST",
    body: { address: "pool", userAddress: "wallet", amountX: "1", amountY: "0", minBinId: 1, maxBinId: 2, strategy: "Spot" },
    headers: {},
    socket: { remoteAddress: "sim-overflow" }
  }, simulationOverflow);
  assert.equal(simulationOverflow.statusCode, 429, "Simulation limiter must fail closed at its bounded key capacity.");

  const quote = quoteModule.createHandler({
    quote: async () => ({ cluster: "devnet", readOnly: true, transactionCreated: false, quote: {} }),
    checkSharedRateLimit: async () => null
  });
  for (let i = 0; i < 2000; i++) {
    const res = response();
    await quote({
      method: "GET",
      query: { address: "pool", minBinId: "1", maxBinId: "2", strategy: "Spot" },
      headers: {},
      socket: { remoteAddress: "quote-" + i }
    }, res);
    assert.equal(res.statusCode, 200);
  }
  const quoteOverflow = response();
  await quote({
    method: "GET",
    query: { address: "pool", minBinId: "1", maxBinId: "2", strategy: "Spot" },
    headers: {},
    socket: { remoteAddress: "quote-overflow" }
  }, quoteOverflow);
  assert.equal(quoteOverflow.statusCode, 429, "Quote limiter must fail closed at its bounded key capacity.");

  process.stdout.write("Devnet rate-limit memory tests passed.\\n");
})().catch(error => {
  process.stderr.write(error.stack + "\\n");
  process.exitCode = 1;
});
