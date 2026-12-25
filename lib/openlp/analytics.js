"use strict";

/**
 * Deterministic accounting helpers. Values are USD unless stated otherwise.
 * These helpers do not forecast returns or calculate DLMM impermanent loss.
 * IL must be supplied by a separately validated position-vs-hold valuation.
 */

class AnalyticsInputError extends Error {
  constructor(message) { super(message); this.name = "AnalyticsInputError"; }
}

function finiteNonNegative(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new AnalyticsInputError(name + " must be a finite non-negative number.");
  }
  return value;
}

function finiteSigned(value, name) {\n  if (typeof value !== "number" || !Number.isFinite(value)) {\n    throw new AnalyticsInputError(name + " must be a finite number.");\n  }\n  return value;\n}\n\nfunction calculateNetPnlVsHold(input) {
  if (!input || typeof input !== "object") throw new AnalyticsInputError("Accounting input is required.");
  const fees = finiteNonNegative(input.grossFeesUsd, "grossFeesUsd");
  const incentives = finiteNonNegative(input.incentivesUsd, "incentivesUsd");
  const il = finiteSigned(input.impermanentLossVsHoldUsd, "impermanentLossVsHoldUsd");
  const costs = input.costs || {};
  const costKeys = ["entryFeesUsd", "exitFeesUsd", "rebalanceFeesUsd", "estimatedSlippageUsd", "networkFeesUsd"];
  const costBreakdown = {};
  let totalCosts = 0;
  for (const key of costKeys) {
    const value = costs[key] === undefined ? 0 : finiteNonNegative(costs[key], key);
    costBreakdown[key] = value;
    totalCosts += value;
  }
  const netPnlVsHoldUsd = fees + incentives - il - totalCosts;
  return {
    grossFeesUsd: fees,
    incentivesUsd: incentives,
    impermanentLossVsHoldUsd: il,
    costs: costBreakdown,
    totalCostsUsd: totalCosts,
    netPnlVsHoldUsd,
    methodology: "fees_plus_incentives_minus_IL_vs_hold_minus_costs",
    isForecast: false
  };
}

/**
 * Simple historical fee-rate annualisation, not an APY promise.
 * annualization is valid only when the measured fee interval is representative.
 */
function annualizedFeeRate(input) {
  if (!input || typeof input !== "object") throw new AnalyticsInputError("Fee-rate input is required.");
  const fees = finiteNonNegative(input.feesUsd, "feesUsd");
  const liquidity = finiteNonNegative(input.averageLiquidityUsd, "averageLiquidityUsd");
  const seconds = finiteNonNegative(input.intervalSeconds, "intervalSeconds");
  const yearSeconds = input.yearSeconds === undefined ? 31536000 : finiteNonNegative(input.yearSeconds, "yearSeconds");
  if (liquidity === 0) throw new AnalyticsInputError("averageLiquidityUsd must be greater than zero.");
  if (seconds === 0) throw new AnalyticsInputError("intervalSeconds must be greater than zero.");
  if (yearSeconds === 0) throw new AnalyticsInputError("yearSeconds must be greater than zero.");
  const observedRate = fees / liquidity;
  return {
    observedFeeRate: observedRate,
    annualizedFeeRate: observedRate * (yearSeconds / seconds),
    intervalSeconds: seconds,
    yearSeconds,
    isForecast: false,
    warning: "Historical annualisation only; it is not a prediction of future fees or LP return."
  };
}

module.exports = { calculateNetPnlVsHold, annualizedFeeRate, AnalyticsInputError };
