"use strict";

/**
 * Read-only adapter for Meteora SDK BinLiquidity windows.
 * The SDK client is injected so unit tests do not need an RPC connection.
 * A window around the active bin is NOT a complete pool-liquidity census.
 */

class BinSnapshotError extends Error {
  constructor(message) { super(message); this.name = "BinSnapshotError"; }
}

function boundedCount(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 350) {
    throw new BinSnapshotError(name + " must be an integer between 0 and 350.");
  }
  return value;
}

function decimalCount(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 18) {
    throw new BinSnapshotError(name + " must be an integer between 0 and 18.");
  }
  return value;
}

function rawAmountToUi(raw, decimals, name) {
  let amount;
  try {
    if (typeof raw === "bigint") amount = raw;
    else if (typeof raw === "string" && /^\d+$/.test(raw)) amount = BigInt(raw);
    else if (raw && typeof raw.toString === "function" && /^\d+$/.test(raw.toString())) amount = BigInt(raw.toString());
    else throw new Error("invalid");
  } catch {
    throw new BinSnapshotError(name + " must be a non-negative integer token amount.");
  }
  if (amount < 0n) throw new BinSnapshotError(name + " must not be negative.");
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const fraction = amount % scale;
  const text = decimals === 0
    ? whole.toString()
    : whole.toString() + "." + fraction.toString().padStart(decimals, "0");
  const result = Number(text);
  if (!Number.isFinite(result)) throw new BinSnapshotError(name + " exceeds supported numeric precision.");
  return result;
}

function normalizeBinWindow(result, options = {}) {
  if (!result || typeof result !== "object" || !Array.isArray(result.bins)) {
    throw new BinSnapshotError("Meteora SDK returned an invalid bin-window response.");
  }
  if (!Number.isInteger(result.activeBin)) {
    throw new BinSnapshotError("Meteora SDK response is missing an integer active bin.");
  }
  const tokenXDecimals = decimalCount(options.tokenXDecimals, "tokenXDecimals");
  const tokenYDecimals = decimalCount(options.tokenYDecimals, "tokenYDecimals");
  const seen = new Set();
  const bins = result.bins.map((bin, index) => {
    if (!bin || !Number.isInteger(bin.binId)) {
      throw new BinSnapshotError("Bin " + index + " is missing an integer binId.");
    }
    if (seen.has(bin.binId)) throw new BinSnapshotError("Duplicate binId " + bin.binId + ".");
    seen.add(bin.binId);
    const xAmountRaw = String(bin.xAmount);
    const yAmountRaw = String(bin.yAmount);
    const xAmount = rawAmountToUi(bin.xAmount, tokenXDecimals, "bins[" + index + "].xAmount");
    const yAmount = rawAmountToUi(bin.yAmount, tokenYDecimals, "bins[" + index + "].yAmount");
    const pricePerToken = typeof bin.pricePerToken === "string" && Number.isFinite(Number(bin.pricePerToken))
      ? bin.pricePerToken : null;
    return {
      binId: bin.binId,
      xAmountRaw,
      yAmountRaw,
      xAmount,
      yAmount,
      price: pricePerToken === null ? null : Number(pricePerToken),
      pricePerToken,
      pricePerLamport: typeof bin.price === "string" ? bin.price : null,
      liquidityUsd: null
    };
  });
  return {
    activeBinId: result.activeBin,
    observedBinCount: bins.length,
    bins,
    tokenXDecimals,
    tokenYDecimals,
    coverage: {
      kind: "active_bin_window",
      complete: false,
      minBinId: bins.length ? Math.min(...bins.map(bin => bin.binId)) : null,
      maxBinId: bins.length ? Math.max(...bins.map(bin => bin.binId)) : null,
      warning: "This is only the requested window around the active bin. It does not represent every initialized bin array or all pool liquidity."
    },
    source: "meteora_dlmm_typescript_sdk",
    valuation: { status: "unvalued", reason: "USD prices have not been supplied." },
    observedAt: new Date().toISOString()
  };
}

async function readBinWindow(dlmmPool, options = {}) {
  if (!dlmmPool || typeof dlmmPool.getBinsAroundActiveBin !== "function") {
    throw new BinSnapshotError("A hydrated Meteora DLMM pool client is required.");
  }
  const leftBins = boundedCount(options.leftBins, "leftBins");
  const rightBins = boundedCount(options.rightBins, "rightBins");
  if (leftBins + rightBins === 0) throw new BinSnapshotError("At least one side of the active-bin window must be requested.");
  const result = await dlmmPool.getBinsAroundActiveBin(leftBins, rightBins);
  return normalizeBinWindow(result, options);
}


function decimalPriceToScaled(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new BinSnapshotError(name + " must be a positive finite USD price.");
  }
  const text = value.toFixed(12);
  const parts = text.split(".");
  const digits = parts.join("");
  if (parts.length !== 2 || parts[0].length === 0 || parts[1].length !== 12 ||
      !Array.from(digits).every(character => character >= "0" && character <= "9")) {
    throw new BinSnapshotError(name + " cannot be represented at the supported price precision.");
  }
  const scaled = BigInt(parts[0] + (parts[1] || "").padEnd(12, "0"));
  if (scaled <= 0n) throw new BinSnapshotError(name + " is below supported price precision.");
  return scaled;
}

function valueBinWindowUsd(snapshot, options = {}) {
  if (!snapshot || !Array.isArray(snapshot.bins) || !snapshot.coverage) {
    throw new BinSnapshotError("A normalized bin snapshot is required.");
  }
  const tokenXUsd = options.tokenXUsd;
  const tokenYUsd = options.tokenYUsd;
  if (typeof tokenXUsd !== "number" || !Number.isFinite(tokenXUsd) || tokenXUsd <= 0 ||
      typeof tokenYUsd !== "number" || !Number.isFinite(tokenYUsd) || tokenYUsd <= 0) {
    throw new BinSnapshotError("Positive finite USD prices for both pool tokens are required.");
  }
  if (typeof options.observedAt !== "string" || !Number.isFinite(Date.parse(options.observedAt))) {
    throw new BinSnapshotError("A valid price observedAt timestamp is required.");
  }
  if (!Number.isInteger(options.maxAgeMs) || options.maxAgeMs <= 0) {
    throw new BinSnapshotError("A positive maxAgeMs freshness limit is required.");
  }
  const asOfMs = options.asOfMs === undefined ? Date.now() : options.asOfMs;
  if (!Number.isFinite(asOfMs)) throw new BinSnapshotError("asOfMs must be a finite timestamp.");
  const priceAgeMs = asOfMs - Date.parse(options.observedAt);
  if (priceAgeMs < 0 || priceAgeMs > options.maxAgeMs) {
    throw new BinSnapshotError("USD price observations are stale or from the future; bin valuation is blocked.");
  }
  const priceX = decimalPriceToScaled(tokenXUsd, "tokenXUsd");
  const priceY = decimalPriceToScaled(tokenYUsd, "tokenYUsd");
  const tokenXScale = 10n ** BigInt(snapshot.tokenXDecimals);
  const tokenYScale = 10n ** BigInt(snapshot.tokenYDecimals);
  const priceScale = 10n ** 12n;
  const usdScale = 10n ** 8n;
  let totalScaled = 0n;
  const bins = snapshot.bins.map(bin => {
    const xRaw = BigInt(bin.xAmountRaw);
    const yRaw = BigInt(bin.yAmountRaw);
    const xUsdScaled = (xRaw * priceX * usdScale) / (tokenXScale * priceScale);
    const yUsdScaled = (yRaw * priceY * usdScale) / (tokenYScale * priceScale);
    const liquidityUsdScaled = xUsdScaled + yUsdScaled;
    if (liquidityUsdScaled > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new BinSnapshotError("A bin USD value exceeds supported numeric precision.");
    }
    totalScaled += liquidityUsdScaled;
    return {
      ...bin,
      liquidityUsdScaled: liquidityUsdScaled.toString(),
      liquidityUsd: Number(liquidityUsdScaled) / Number(usdScale)
    };
  });
  if (totalScaled > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new BinSnapshotError("Total USD valuation exceeds supported numeric precision.");
  }
  const totalObservedLiquidityUsd = Number(totalScaled) / Number(usdScale);
  if (!Number.isFinite(totalObservedLiquidityUsd)) {
    throw new BinSnapshotError("USD valuation exceeded supported numeric precision.");
  }
  return {
    ...snapshot,
    bins,
    totalObservedLiquidityUsd,
    valuation: {
      status: "valued",
      tokenXUsd,
      tokenYUsd,
      priceObservedAt: options.observedAt,
      priceAgeMs,
      maxAgeMs: options.maxAgeMs,
      method: "token_amounts_times_external_usd_prices"
    },
    // A window remains incomplete even after valuation.
    coverage: { ...snapshot.coverage, complete: false }
  };
}

function analyzeBinWindow(snapshot) {
  if (!snapshot || snapshot.valuation?.status !== "valued") {
    throw new BinSnapshotError("A fresh, USD-valued bin snapshot is required for distribution analysis.");
  }
  const { summarizeBinDistribution } = require("./analytics");
  let metrics;
  try {
    metrics = summarizeBinDistribution({
      activeBinId: snapshot.activeBinId,
      bins: snapshot.bins.map(bin => ({ binId: bin.binId, price: bin.price, liquidityUsd: bin.liquidityUsd }))
    });
  } catch (error) {
    throw new BinSnapshotError("Bin distribution analysis failed: " + error.message);
  }
  return {
    ...metrics,
    scope: "observed_active_bin_window",
    coverageComplete: false,
    coverageWarning: snapshot.coverage.warning,
    valuation: snapshot.valuation,
    isForecast: false
  };
}

module.exports = { readBinWindow, normalizeBinWindow, valueBinWindowUsd, analyzeBinWindow, rawAmountToUi, BinSnapshotError };
