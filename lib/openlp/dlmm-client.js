"use strict";

const { readBinWindow, BinSnapshotError } = require("./bin-snapshot");
const { validateAddress } = require("./meteora");
const { createRpcClient } = require("../solana/rpc-client");
const { createRpcFetch } = require("../solana/rpc-fetch-adapter");

function resolveRpcUrl(value) {
  if (typeof value !== "string" || value.length > 2048) {
    throw new BinSnapshotError("A Solana RPC endpoint must be configured as HTTPS.");
  }
  let url;
  try { url = new URL(value); }
  catch { throw new BinSnapshotError("The Solana RPC endpoint is not a valid URL."); }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.hash) {
    throw new BinSnapshotError("The Solana RPC endpoint must use HTTPS and must not embed credentials.");
  }
  return url.toString();
}

function resolveRpcConfig(options = {}, env = process.env) {
  const primaryCandidate = options.rpcUrl || env.HELIUS_RPC_URL || env.SOLANA_RPC_URL || env.RPC_URL || env.ALCHEMY_RPC_URL;
  const fallbackCandidate = options.fallbackRpcUrl || (
    primaryCandidate && env.ALCHEMY_RPC_URL && primaryCandidate !== env.ALCHEMY_RPC_URL
      ? env.ALCHEMY_RPC_URL : null
  );
  return {
    primaryRpcUrl: resolveRpcUrl(primaryCandidate),
    fallbackRpcUrl: fallbackCandidate ? resolveRpcUrl(fallbackCandidate) : null
  };
}

function resolveCluster(options = {}, env = process.env) {
  const cluster = options.cluster || env.SOLANA_CLUSTER || "mainnet-beta";
  if (cluster !== "mainnet-beta" && cluster !== "devnet") {
    throw new BinSnapshotError("SOLANA_CLUSTER must be mainnet-beta or devnet.");
  }
  return cluster;
}

function loadDependencies(options) {
  const sdk = options.sdk || require("@meteora-ag/dlmm");
  const web3 = options.web3 || require("@solana/web3.js");
  const DLMM = sdk && (sdk.default || sdk.DLMM || sdk);
  if (!DLMM || typeof DLMM.create !== "function" ||
      !web3 || typeof web3.Connection !== "function" || typeof web3.PublicKey !== "function") {
    throw new BinSnapshotError("The installed Meteora DLMM SDK and @solana/web3.js exports are incompatible.");
  }
  return { DLMM, web3 };
}

/**
 * Creates a read-only hydrated Meteora DLMM client and returns a bounded
 * active-bin window. RPC credentials are read only from server configuration;
 * this function never accepts a signer or builds a transaction.
 */
async function fetchDlmmBinWindow(options = {}) {
  const poolAddress = validateAddress(options.poolAddress);
  const leftBins = options.leftBins;
  const rightBins = options.rightBins;
  if (!Number.isInteger(leftBins) || leftBins < 0 || leftBins > 350 ||
      !Number.isInteger(rightBins) || rightBins < 0 || rightBins > 350 ||
      leftBins + rightBins === 0) {
    throw new BinSnapshotError("A non-empty active-bin window with each side between 0 and 350 bins is required.");
  }
  const cluster = resolveCluster(options);
  const { primaryRpcUrl, fallbackRpcUrl } = resolveRpcConfig(options);
  const { DLMM, web3 } = loadDependencies(options);
  const rpcClient = options.rpcClient || createRpcClient({
    primaryUrl: primaryRpcUrl,
    fallbackUrl: fallbackRpcUrl,
    fetchImpl: options.rpcFetchImpl
  });
  const rpcFetch = createRpcFetch(rpcClient);
  const rpc = new web3.Connection(primaryRpcUrl, { commitment: "confirmed", fetch: rpcFetch });
  const address = new web3.PublicKey(poolAddress);
  const pool = await DLMM.create(rpc, address, { cluster });
  if (!pool || !pool.tokenX || !pool.tokenY || !pool.tokenX.mint || !pool.tokenY.mint ||
      !pool.tokenX.mint.data || !pool.tokenY.mint.data) {
    throw new BinSnapshotError("Meteora SDK did not return token mint metadata for this pool.");
  }
  const tokenXDecimals = pool.tokenX.mint.data.decimals;
  const tokenYDecimals = pool.tokenY.mint.data.decimals;
  const snapshot = await readBinWindow(pool, {
    leftBins: options.leftBins,
    rightBins: options.rightBins,
    tokenXDecimals,
    tokenYDecimals
  });
  return {
    ...snapshot,
    poolAddress,
    tokenXMint: pool.tokenX.mint.address || null,
    tokenYMint: pool.tokenY.mint.address || null,
    rpcCluster: cluster,
    rpcFailoverEnabled: Boolean(fallbackRpcUrl),
    readOnly: true
  };
}

module.exports = { fetchDlmmBinWindow, resolveRpcUrl, resolveRpcConfig, resolveCluster };
