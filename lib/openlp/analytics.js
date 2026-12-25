"use strict";

/**
 * Deterministic, descriptive analytics only.
 * No metric here is a forecast, recommendation, or proof of pool safety.
 */
class AnalyticsInputError extends Error {
  constructor(message) { super(message); this.name = "AnalyticsInputError"; }
}

function finite(value, name, { min = -Infinity, exclusiveMin = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) || (exclusiveMin ? value <= min : value < min)) {
    throw new AnalyticsInputError(name + " is outside its permitted numeric domain.");
  }
  return value;
}

function finiteNonNegative(value, name) { return finite(value, name, { min: 0 }); }
function finiteSigned(value, name) { return finite(value, name); }

function calculateNetPnlVsHold(input) {
  if (!input || typeof input !== "object") throw new AnalyticsInputError("Accounting input is required.");
  const fees = finiteNonNegative(input.grossFeesUsd, "grossFeesUsd");
  const incentives = finiteNonNegative(input.incentivesUsd, "incentivesUsd");
  const benchmarkDifference = finiteSigned(input.impermanentLossVsHoldUsd, "impermanentLossVsHoldUsd");
  const costs = input.costs || {};
  const keys = ["entryFeesUsd", "exitFeesUsd", "rebalanceFeesUsd", "estimatedSlippageUsd", "networkFeesUsd"];
  const breakdown = {};
  let totalCosts = 0;
  for (const key of keys) {
    const value = costs[key] === undefined ? 0 : finiteNonNegative(costs[key], key);
    breakdown[key] = value;
    totalCosts += value;
  }
  return {
    grossFeesUsd: fees,
    incentivesUsd: incentives,
    impermanentLossVsHoldUsd: benchmarkDifference,
    costs: breakdown,
    totalCostsUsd: totalCosts,
    netPnlVsHoldUsd: fees + incentives - benchmarkDifference - totalCosts,
    methodology: "fees_plus_incentives_minus_signed_benchmark_difference_minus_costs",
    isForecast: false
  };
}

function annualizedFeeRate(input) {
  if (!input || typeof input !== "object") throw new AnalyticsInputError("Fee-rate input is required.");
  const fees = finiteNonNegative(input.feesUsd, "feesUsd");
  const liquidity = finite(input.averageLiquidityUsd, "averageLiquidityUsd", { min: 0, exclusiveMin: true });
  const seconds = finite(input.intervalSeconds, "intervalSeconds", { min: 0, exclusiveMin: true });
  const yearSeconds = input.yearSeconds === undefined ? 31536000 : finite(input.yearSeconds, "yearSeconds", { min: 0, exclusiveMin: true });
  const observedRate = fees / liquidity;
  return {
    observedFeeRate: observedRate,
    annualizedFeeRate: observedRate * (yearSeconds / seconds),
    intervalSeconds: seconds,
    yearSeconds,
    isForecast: false,
    warning: "Historical annualisation only; not a prediction of future fees or LP return."
  };
}

/**
 * Summarises a single observed DLMM bin snapshot.
 * liquidityUsd must already be valued consistently in USD by the caller.
 * Metrics describe the supplied bins only; incomplete bin coverage is not inferred.
 */
function summarizeBinDistribution(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.bins) || input.bins.length === 0) {
    throw new AnalyticsInputError("A non-empty bin snapshot is required.");
  }
  if (!Number.isInteger(input.activeBinId)) throw new AnalyticsInputError("activeBinId must be an integer.");
  const seen = new Set();
  const bins = input.bins.map((bin, index) => {
    if (!bin || !Number.isInteger(bin.binId)) throw new AnalyticsInputError("Each bin requires an integer binId.");
    if (seen.has(bin.binId)) throw new AnalyticsInputError("Duplicate binId detected.");
    seen.add(bin.binId);
    const liquidityUsd = finiteNonNegative(bin.liquidityUsd, "bins[" + index + "].liquidityUsd");
    const price = finite(bin.price, "bins[" + index + "].price", { min: 0, exclusiveMin: true });
    return { binId: bin.binId, liquidityUsd, price };
  });
  const total = bins.reduce((sum, bin) => sum + bin.liquidityUsd, 0);
  if (!(total > 0)) throw new AnalyticsInputError("Total observed bin liquidity must be greater than zero.");
  const sorted = [...bins].sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  const shares = bins.map(bin => bin.liquidityUsd / total);
  const hhi = shares.reduce((sum, share) => sum + share * share, 0);
  const entropy = -shares.reduce((sum, share) => share === 0 ? sum : sum + share * Math.log(share), 0);
  const active = bins.find(bin => bin.binId === input.activeBinId);
  const below = bins.filter(bin => bin.binId < input.activeBinId).reduce((sum, bin) => sum + bin.liquidityUsd, 0);
  const above = bins.filter(bin => bin.binId > input.activeBinId).reduce((sum, bin) => sum + bin.liquidityUsd, 0);
  return {
    observedBinCount: bins.length,
    totalObservedLiquidityUsd: total,
    activeBinLiquidityUsd: active ? active.liquidityUsd : 0,
    activeBinLiquidityShare: active ? active.liquidityUsd / total : 0,
    liquidityBelowActiveUsd: below,
    liquidityAboveActiveUsd: above,
    topFiveLiquidityShare: sorted.slice(0, 5).reduce((sum, bin) => sum + bin.liquidityUsd, 0) / total,
    herfindahlIndex: hhi,
    effectiveBinCount: 1 / hhi,
    shannonEntropy: entropy,
    minObservedBinId: Math.min(...bins.map(bin => bin.binId)),
    maxObservedBinId: Math.max(...bins.map(bin => bin.binId)),
    coverageWarning: "Metrics describe only the supplied bin snapshot. Confirm complete bin coverage, consistent USD valuation, and timestamp before comparing pools.",
    isForecast: false
  };
}

module.exports = { calculateNetPnlVsHold, annualizedFeeRate, summarizeBinDistribution, AnalyticsInputError };
