"use strict";

const assert = require("node:assert/strict");
const { calculateNetPnlVsHold, annualizedFeeRate, summarizeBinDistribution, summarizeReturns, historicalVarCvar } = require("../lib/openlp/analytics");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

try {
  test("net PnL versus hold accounts for fees, incentives, benchmark difference and costs", () => {
    const result = calculateNetPnlVsHold({
      grossFeesUsd: 4, incentivesUsd: 1, impermanentLossVsHoldUsd: 2,
      costs: { entryFeesUsd: 0.2, exitFeesUsd: 0.1, rebalanceFeesUsd: 0.3, estimatedSlippageUsd: 0.2, networkFeesUsd: 0.2 }
    });
    assert.equal(result.totalCostsUsd, 1);
    assert.equal(result.netPnlVsHoldUsd, 2);
    assert.equal(result.isForecast, false);
  });

  test("negative benchmark difference correctly represents LP outperformance", () => {
    assert.equal(calculateNetPnlVsHold({ grossFeesUsd: 0, incentivesUsd: 0, impermanentLossVsHoldUsd: -2 }).netPnlVsHoldUsd, 2);
  });

  test("annualizes historical fees without presenting the result as a forecast", () => {
    const result = annualizedFeeRate({ feesUsd: 10, averageLiquidityUsd: 1000, intervalSeconds: 86400 });
    assert.equal(result.observedFeeRate, 0.01);
    assert.equal(result.annualizedFeeRate, 0.01 * (31536000 / 86400));
    assert.equal(result.isForecast, false);
  });

  test("rejects invalid denominators and negative fees", () => {
    assert.throws(() => annualizedFeeRate({ feesUsd: 1, averageLiquidityUsd: 0, intervalSeconds: 10 }));
    assert.throws(() => annualizedFeeRate({ feesUsd: 1, averageLiquidityUsd: 100, intervalSeconds: 0 }));
    assert.throws(() => annualizedFeeRate({ feesUsd: -1, averageLiquidityUsd: 100, intervalSeconds: 10 }));
  });

  test("bin summary computes concentration and active-bin metrics", () => {
    const result = summarizeBinDistribution({
      activeBinId: 10,
      bins: [
        { binId: 9, price: 0.99, liquidityUsd: 25 },
        { binId: 10, price: 1, liquidityUsd: 50 },
        { binId: 11, price: 1.01, liquidityUsd: 25 }
      ]
    });
    assert.equal(result.observedBinCount, 3);
    assert.equal(result.totalObservedLiquidityUsd, 100);
    assert.equal(result.activeBinLiquidityShare, 0.5);
    assert.equal(result.herfindahlIndex, 0.375);
    assert.equal(result.effectiveBinCount, 1 / 0.375);
    assert.equal(result.isForecast, false);
  });

  test("bin summary rejects duplicate bins, negative liquidity and empty totals", () => {
    assert.throws(() => summarizeBinDistribution({ activeBinId: 1, bins: [{ binId: 1, price: 1, liquidityUsd: 1 }, { binId: 1, price: 2, liquidityUsd: 1 }] }));
    assert.throws(() => summarizeBinDistribution({ activeBinId: 1, bins: [{ binId: 1, price: 1, liquidityUsd: -1 }] }));
    assert.throws(() => summarizeBinDistribution({ activeBinId: 1, bins: [{ binId: 1, price: 1, liquidityUsd: 0 }] }));
  });


  test("summarizes observed returns with explicit sampling assumptions", () => {
    const result = summarizeReturns({ returns: [0.02, -0.01, 0.01, -0.02], intervalSeconds: 86400 });
    assert.equal(result.observations, 4);
    assert.equal(result.annualizationIntervalSeconds, 86400);
    assert.ok(result.sampleVolatilityPerInterval > 0);
    assert.ok(result.downsideDeviationPerInterval > 0);
  });

  test("returns null Sharpe and Sortino when their denominators are zero", () => {
    const result = summarizeReturns({ returns: [0, 0, 0] });
    assert.equal(result.sharpePerInterval, null);
    assert.equal(result.sortinoPerInterval, null);
  });

  test("calculates empirical lower-tail VaR and CVaR using nearest rank", () => {
    const result = historicalVarCvar({ returns: [-0.10, -0.05, 0, 0.01, 0.02], alpha: 0.4 });
    assert.equal(result.quantileReturn, -0.05);
    assert.equal(result.varLoss, 0.05);
    assert.ok(Math.abs(result.cvarLoss - 0.075) < 1e-12);
    assert.equal(result.tailObservations, 2);
  });

  test("rejects invalid return samples and tail probabilities", () => {
    assert.throws(() => summarizeReturns({ returns: [0.1] }));
    assert.throws(() => summarizeReturns({ returns: [0, Infinity] }));
    assert.throws(() => historicalVarCvar({ returns: [0, -0.1], alpha: 0 }));
    assert.throws(() => historicalVarCvar({ returns: [0, -0.1], alpha: 1 }));
  });

  process.stdout.write("\n" + passed + " analytics tests passed.\n");
} catch (error) {
  process.stderr.write(error.stack + "\n");
  process.exitCode = 1;
}
