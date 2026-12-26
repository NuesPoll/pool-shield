"use strict";
const { validateAddress } = require("./meteora");
const { resolveDevnetRpcUrl, assertDevnetCluster, verifyDevnetGenesis } = require("./devnet-execution-guard");
function loadDependencies(options) {
  const sdk = options.sdk || require("@meteora-ag/dlmm");
  const web3 = options.web3 || require("@solana/web3.js");
  const DLMM = sdk && (sdk.default || sdk.DLMM || sdk);
  if (!DLMM || typeof DLMM.create !== "function" || !web3 ||
      typeof web3.Connection !== "function" || typeof web3.PublicKey !== "function") {
    throw new Error("The Meteora DLMM SDK or Solana web3.js exports are incompatible.");
  }
  return { DLMM, web3 };
}
function publicKeyString(value) {
  if (typeof value === "string") return value;
  if (value && typeof value.toBase58 === "function") return value.toBase58();
  return null;
}
async function fetchDevnetPoolSnapshot(options = {}) {
  assertDevnetCluster(options.cluster || "devnet");
  const poolAddress = validateAddress(options.poolAddress);
  const rpcUrl = resolveDevnetRpcUrl({ rpcUrl: options.rpcUrl }, options.env || process.env);
  const { DLMM, web3 } = loadDependencies(options);
  const connection = options.connection || new web3.Connection(rpcUrl, { commitment: "confirmed" });
  await verifyDevnetGenesis(connection);
  const pool = await DLMM.create(connection, new web3.PublicKey(poolAddress), { cluster: "devnet" });
  if (!pool || !pool.tokenX?.mint?.data || !pool.tokenY?.mint?.data ||
      typeof pool.getActiveBin !== "function") {
    throw new Error("Meteora did not return complete DLMM pool metadata.");
  }
  const activeBin = await pool.getActiveBin();
  if (!activeBin || !Number.isSafeInteger(activeBin.binId) ||
      activeBin.price === undefined || activeBin.price === null) {
    throw new Error("Meteora returned invalid active-bin data.");
  }
  const tokenXMint = publicKeyString(pool.tokenX.mint.address);
  const tokenYMint = publicKeyString(pool.tokenY.mint.address);
  const tokenXDecimals = pool.tokenX.mint.data.decimals;
  const tokenYDecimals = pool.tokenY.mint.data.decimals;
  if (!tokenXMint || !tokenYMint ||
      !Number.isInteger(tokenXDecimals) || tokenXDecimals < 0 || tokenXDecimals > 18 ||
      !Number.isInteger(tokenYDecimals) || tokenYDecimals < 0 || tokenYDecimals > 18) {
    throw new Error("Meteora returned invalid token mint metadata.");
  }
  const binStep = pool.lbPair?.binStep;
  return Object.freeze({
    cluster: "devnet", readOnly: true, poolAddress, tokenXMint, tokenYMint,
    tokenXDecimals, tokenYDecimals,
    binStep: binStep === undefined || binStep === null ? null : String(binStep.toString()),
    activeBin: { binId: activeBin.binId, price: String(activeBin.price) },
    observedAt: new Date().toISOString()
  });
}
module.exports = { fetchDevnetPoolSnapshot };
async function quoteDevnetPosition(options = {}) {
  assertDevnetCluster(options.cluster || "devnet");
  const poolAddress = validateAddress(options.poolAddress);
  const minBinId = options.minBinId;
  const maxBinId = options.maxBinId;
  if (!Number.isSafeInteger(minBinId) || !Number.isSafeInteger(maxBinId) || minBinId > maxBinId || maxBinId - minBinId + 1 > 350) {
    throw new Error("Choose a valid bin range no wider than 350 bins.");
  }
  const strategyName = options.strategy || "Spot";
  if (!["Spot", "Curve", "BidAsk"].includes(strategyName)) throw new Error("Choose Spot, Curve or BidAsk as the LP strategy.");
  const rpcUrl = resolveDevnetRpcUrl({ rpcUrl: options.rpcUrl }, options.env || process.env);
  const sdk = options.sdk || require("@meteora-ag/dlmm");
  const web3 = options.web3 || require("@solana/web3.js");
  const DLMM = sdk && (sdk.default || sdk.DLMM || sdk);
  const StrategyType = sdk && sdk.StrategyType;
  if (!DLMM || typeof DLMM.create !== "function" || !StrategyType || StrategyType[strategyName] === undefined ||
      !web3 || typeof web3.Connection !== "function" || typeof web3.PublicKey !== "function") {
    throw new Error("The installed Meteora SDK does not expose the required position-quote methods.");
  }
  const connection = options.connection || new web3.Connection(rpcUrl, { commitment: "confirmed" });
  await verifyDevnetGenesis(connection);
  const pool = await DLMM.create(connection, new web3.PublicKey(poolAddress), { cluster: "devnet" });
  if (!pool || typeof pool.getActiveBin !== "function" || typeof pool.quoteCreatePosition !== "function") {
    throw new Error("Meteora position quote methods are unavailable for this pool.");
  }
  const activeBin = await pool.getActiveBin();
  if (!activeBin || !Number.isSafeInteger(activeBin.binId)) throw new Error("Meteora returned an invalid active bin.");
  if (Math.abs(minBinId - activeBin.binId) > 350 || Math.abs(maxBinId - activeBin.binId) > 350) {
    throw new Error("The selected bin range must stay within 350 bins of the current active bin.");
  }
  const quote = await pool.quoteCreatePosition({ strategy: { minBinId, maxBinId, strategyType: StrategyType[strategyName] } });
  const fields = ["positionCount", "positionCost", "positionReallocCost", "bitmapExtensionCost", "binArraysCount", "binArrayCost", "transactionCount"];
  const normalized = {};
  for (const field of fields) {
    const value = Number(quote && quote[field]);
    if (!Number.isFinite(value) || value < 0) throw new Error("Meteora returned an incomplete position cost estimate.");
    normalized[field] = value;
  }
  // Meteora SDK 1.9.17 returns positionCost, bitmapExtensionCost and
  // binArrayCost in lamports, but positionReallocCost in SOL.
  const LAMPORTS_PER_SOL = 1_000_000_000;
  for (const field of ["positionCount", "binArraysCount", "transactionCount", "positionCost", "bitmapExtensionCost", "binArrayCost"]) {
    if (!Number.isSafeInteger(normalized[field])) {
      throw new Error("Meteora returned an unsafe integer position cost estimate.");
    }
  }
  const reallocLamports = Math.round(normalized.positionReallocCost * LAMPORTS_PER_SOL);
  if (!Number.isSafeInteger(reallocLamports) ||
      Math.abs(normalized.positionReallocCost * LAMPORTS_PER_SOL - reallocLamports) > 1e-6) {
    throw new Error("Meteora returned an invalid position reallocation estimate.");
  }
  const costBreakdownLamports = Object.freeze({
    positionCreation: normalized.positionCost,
    positionReallocation: reallocLamports,
    bitmapExtension: normalized.bitmapExtensionCost,
    binArrays: normalized.binArrayCost
  });
  const totalRentLamports = Object.values(costBreakdownLamports).reduce((total, value) => total + value, 0);
  if (!Number.isSafeInteger(totalRentLamports)) {
    throw new Error("Meteora returned a rent estimate outside safe integer precision.");
  }
  const costBreakdownSol = Object.freeze(Object.fromEntries(
    Object.entries(costBreakdownLamports).map(([key, value]) => [key, value / LAMPORTS_PER_SOL])
  ));
  const estimatedRentSol = totalRentLamports / LAMPORTS_PER_SOL;
  return Object.freeze({
    cluster: "devnet", readOnly: true, transactionCreated: false, poolAddress,
    activeBinId: activeBin.binId, minBinId, maxBinId, strategy: strategyName,
    estimatedRentSol, costBreakdownSol, quote: normalized,
    exclusions: ["Token deposit amounts", "Associated token account rent", "Network transaction fees", "Final on-chain rent may differ"],
    observedAt: new Date().toISOString()
  });
}
module.exports.quoteDevnetPosition = quoteDevnetPosition;

