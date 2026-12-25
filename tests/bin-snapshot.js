"use strict";

const assert = require("node:assert/strict");
const { readBinWindow, normalizeBinWindow, valueBinWindowUsd, analyzeBinWindow, rawAmountToUi } = require("../lib/openlp/bin-snapshot");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

(async () => {
  await test("reads a bounded active-bin window from an injected SDK client", async () => {
    let args;
    const pool = {
      getBinsAroundActiveBin: async (left, right) => {
        args = [left, right];
        return {
          activeBin: 100,
          bins: [
            { binId: 99, xAmount: 1_000_000n, yAmount: 0n, price: "0.99", pricePerToken: "0.99" },
            { binId: 100, xAmount: 0n, yAmount: 2_000_000n, price: "1", pricePerToken: "1" },
            { binId: 101, xAmount: 500_000n, yAmount: 500_000n, price: "1.01", pricePerToken: "1.01" }
          ]
        };
      }
    };
    const result = await readBinWindow(pool, { leftBins: 1, rightBins: 1, tokenXDecimals: 6, tokenYDecimals: 6 });
    assert.deepEqual(args, [1, 1]);
    assert.equal(result.activeBinId, 100);
    assert.equal(result.observedBinCount, 3);
    assert.equal(result.bins[0].xAmount, 1);
    assert.equal(result.bins[1].yAmount, 2);
    assert.equal(result.coverage.complete, false);
    assert.equal(result.valuation.status, "unvalued");
  });

  await test("values bins only with fresh, explicit USD prices", async () => {
    const snapshot = normalizeBinWindow({
      activeBin: 5,
      bins: [{ binId: 5, xAmount: 1_500_000n, yAmount: 2_000_000n, price: "1", pricePerToken: "1" }]
    }, { tokenXDecimals: 6, tokenYDecimals: 6 });
    const valued = valueBinWindowUsd(snapshot, {
      tokenXUsd: 2, tokenYUsd: 1,
      observedAt: "2026-12-25T00:00:00.000Z",
      maxAgeMs: 60_000,
      asOfMs: Date.parse("2026-12-25T00:00:30.000Z")
    });
    assert.equal(valued.bins[0].liquidityUsd, 5);
    assert.equal(valued.valuation.priceAgeMs, 30_000);
    assert.equal(valued.coverage.complete, false);
    const report = analyzeBinWindow(valued);
    assert.equal(report.scope, "observed_active_bin_window");
    assert.equal(report.effectiveBinCount, 1);
    assert.equal(report.activeBinLiquidityShare, 1);
    assert.equal(report.coverageComplete, false);
  });

  await test("blocks stale or future price observations", async () => {
    const snapshot = normalizeBinWindow({
      activeBin: 5,
      bins: [{ binId: 5, xAmount: 1n, yAmount: 1n }]
    }, { tokenXDecimals: 0, tokenYDecimals: 0 });
    assert.throws(() => valueBinWindowUsd(snapshot, {
      tokenXUsd: 1, tokenYUsd: 1,
      observedAt: "2026-12-24T00:00:00.000Z",
      maxAgeMs: 1000,
      asOfMs: Date.parse("2026-12-25T00:00:00.000Z")
    }), /stale or from the future/);
    assert.throws(() => valueBinWindowUsd(snapshot, {
      tokenXUsd: 1, tokenYUsd: 1,
      observedAt: "2026-12-25T00:00:01.000Z",
      maxAgeMs: 1000,
      asOfMs: Date.parse("2026-12-25T00:00:00.000Z")
    }), /stale or from the future/);
  });

  await test("rejects malformed SDK snapshots, duplicate bins and unsafe windows", async () => {
    assert.throws(() => normalizeBinWindow({ activeBin: "5", bins: [] }, { tokenXDecimals: 0, tokenYDecimals: 0 }));
    assert.throws(() => normalizeBinWindow({
      activeBin: 5, bins: [{ binId: 5, xAmount: 1n, yAmount: 1n }, { binId: 5, xAmount: 1n, yAmount: 1n }]
    }, { tokenXDecimals: 0, tokenYDecimals: 0 }));
    await assert.rejects(() => readBinWindow({ getBinsAroundActiveBin: async () => ({}) }, { leftBins: 351, rightBins: 0, tokenXDecimals: 0, tokenYDecimals: 0 }));
    assert.throws(() => rawAmountToUi(-1n, 0, "amount"));
  });


  await test("preserves raw integer valuation and rejects values outside exact numeric bounds", async () => {
    const snapshot = normalizeBinWindow({
      activeBin: 1,
      bins: [{ binId: 1, xAmount: 9_007_199_254_740_992n, yAmount: 0n }]
    }, { tokenXDecimals: 0, tokenYDecimals: 0 });
    assert.equal(snapshot.bins[0].xAmountRaw, "9007199254740992");
    assert.throws(() => valueBinWindowUsd(snapshot, {
      tokenXUsd: 1, tokenYUsd: 1,
      observedAt: "2026-12-25T00:00:00.000Z",
      maxAgeMs: 60_000,
      asOfMs: Date.parse("2026-12-25T00:00:30.000Z")
    }), /exceeds supported numeric precision/);
  });

  await test("refuses distribution metrics without valid per-bin prices", async () => {
    const snapshot = normalizeBinWindow({
      activeBin: 7,
      bins: [{ binId: 7, xAmount: 1n, yAmount: 1n }]
    }, { tokenXDecimals: 0, tokenYDecimals: 0 });
    const valued = valueBinWindowUsd(snapshot, {
      tokenXUsd: 1, tokenYUsd: 1,
      observedAt: "2026-12-25T00:00:00.000Z",
      maxAgeMs: 60_000,
      asOfMs: Date.parse("2026-12-25T00:00:30.000Z")
    });
    assert.throws(() => analyzeBinWindow(valued), /analysis failed/);
  });

  process.stdout.write("\\n" + passed + " bin snapshot tests passed.\\n");
})().catch(error => {
  process.stderr.write(error.stack + "\\n");
  process.exitCode = 1;
});
