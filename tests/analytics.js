"use strict";

const assert = require("node:assert/strict");
const { calculateNetPnlVsHold, annualizedFeeRate } = require("../lib/openlp/analytics");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

try {
  test("net PnL vs hold subtracts IL and every cost exactly once", () => {
    const result = calculateNetPnlVsHold({
      grossFeesUsd: 4,
      incentivesUsd: 1,
      impermanentLossVsHoldUsd: 2,
      costs: { entryFeesUsd: 0.2, exitFeesUsd: 0.1, rebalanceFeesUsd: 0.3, estimatedSlippageUsd: 0.2, networkFeesUsd: 0.2 }
    });
    assert.equal(result.totalCostsUsd, 1);
    assert.equal(result.netPnlVsHoldUsd, 2);
    assert.equal(result.isForecast, false);
  });

  test("supports negative IL versus hold when LP outperforms the benchmark", () => {
    const result = calculateNetPnlVsHold({ grossFeesUsd: 0, incentivesUsd: 0, impermanentLossVsHoldUsd: -2 });
    assert.equal(result.netPnlVsHoldUsd, 2);
  });

  test("missing optional costs are treated as zero", () => {
    const result = calculateNetPnlVsHold({ grossFeesUsd: 1, incentivesUsd: 0, impermanentLossVsHoldUsd: 0 });
    assert.equal(result.totalCostsUsd, 0);
    assert.equal(result.netPnlVsHoldUsd, 1);
  });

  test("rejects negative, non-finite and missing financial inputs", () => {
    assert.throws(() => calculateNetPnlVsHold({ grossFeesUsd: -1, incentivesUsd: 0, impermanentLossVsHoldUsd: 0 }));
    assert.throws(() => calculateNetPnlVsHold({ grossFeesUsd: NaN, incentivesUsd: 0, impermanentLossVsHoldUsd: 0 }));
    assert.throws(() => calculateNetPnlVsHold({ grossFeesUsd: 1, incentivesUsd: 0, impermanentLossVsHoldUsd: 0, costs: { networkFeesUsd: -0.1 } }));
  });

  test("annualizes an observed fee rate with explicit interval", () => {
    const result = annualizedFeeRate({ feesUsd: 10, averageLiquidityUsd: 1000, intervalSeconds: 86400 });
    assert.equal(result.observedFeeRate, 0.01);
    assert.equal(result.annualizedFeeRate, 0.01 * (31536000 / 86400));
    assert.equal(result.isForecast, false);
  });

  test("rejects zero denominators and invalid fee inputs", () => {
    assert.throws(() => annualizedFeeRate({ feesUsd: 1, averageLiquidityUsd: 0, intervalSeconds: 10 }));
    assert.throws(() => annualizedFeeRate({ feesUsd: 1, averageLiquidityUsd: 100, intervalSeconds: 0 }));
    assert.throws(() => annualizedFeeRate({ feesUsd: -1, averageLiquidityUsd: 100, intervalSeconds: 10 }));
  });

  process.stdout.write("\\n" + passed + " analytics tests passed.\\n");
} catch (error) {
  process.stderr.write(error.stack + "\\n");
  process.exitCode = 1;
}
