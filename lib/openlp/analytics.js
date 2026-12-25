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


/**
 * Historical return-risk summaries. The caller must supply correctly ordered,
 * non-overlapping simple returns for a consistent sampling interval.
 */
function summarizeReturns(input) {
  if (!input || !Array.isArray(input.returns) || input.returns.length < 2) {
    throw new AnalyticsInputError("At least two observed returns are required.");
  }
  const returns = input.returns.map((value, i) => finiteSigned(value, "returns[" + i + "]"));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  const volatility = Math.sqrt(variance);
  const downside = returns.filter(value => value < 0);
  const downsideDeviation = Math.sqrt(returns.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / returns.length);
  const riskFreeRatePerInterval = input.riskFreeRatePerInterval === undefined
    ? 0 : finiteSigned(input.riskFreeRatePerInterval, "riskFreeRatePerInterval");
  const sharpe = volatility === 0 ? null : (mean - riskFreeRatePerInterval) / volatility;
  const sortino = downsideDeviation === 0 ? null : (mean - riskFreeRatePerInterval) / downsideDeviation;
  const intervalSeconds = input.intervalSeconds === undefined
    ? null : finite(input.intervalSeconds, "intervalSeconds", { min: 0, exclusiveMin: true });
  const yearSeconds = input.yearSeconds === undefined ? 31536000
    : finite(input.yearSeconds, "yearSeconds", { min: 0, exclusiveMin: true });
  return {
    observations: returns.length,
    meanReturnPerInterval: mean,
    sampleVolatilityPerInterval: volatility,
    downsideDeviationPerInterval: downsideDeviation,
    sharpePerInterval: sharpe,
    sortinoPerInterval: sortino,
    annualizedVolatility: intervalSeconds === null ? null : volatility * Math.sqrt(yearSeconds / intervalSeconds),
    annualizationIntervalSeconds: intervalSeconds,
    warning: "Historical descriptive statistics only. Sharpe/Sortino assume comparable sampling intervals and do not establish future risk-adjusted performance.",
    isForecast: false
  };
}

/**
 * Empirical historical VaR/CVaR using the nearest-rank lower-tail quantile.
 * Returns are decimal simple returns, e.g. -0.05 means -5%.
 */
function historicalVarCvar(input) {
  if (!input || !Array.isArray(input.returns) || input.returns.length < 2) {
    throw new AnalyticsInputError("At least two observed returns are required.");
  }
  const alpha = finite(input.alpha, "alpha", { min: 0, exclusiveMin: true });
  if (alpha >= 1) throw new AnalyticsInputError("alpha must be less than one.");
  const returns = input.returns.map((value, i) => finiteSigned(value, "returns[" + i + "]")).sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(alpha * returns.length) - 1);
  const quantileReturn = returns[index];
  const tail = returns.slice(0, index + 1);
  return {
    alpha,
    observations: returns.length,
    varLoss: -quantileReturn,
    cvarLoss: -tail.reduce((sum, value) => sum + value, 0) / tail.length,
    quantileReturn,
    tailObservations: tail.length,
    method: "empirical_nearest_rank_lower_tail",
    warning: "Historical tail-loss estimate; small samples and regime changes can materially understate extreme losses.",
    isForecast: false
  };
}

module.exports = { calculateNetPnlVsHold, annualizedFeeRate, summarizeBinDistribution, summarizeReturns, historicalVarCvar, AnalyticsInputError };
