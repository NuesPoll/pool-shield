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
