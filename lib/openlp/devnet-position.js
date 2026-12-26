"use strict";
const { validateAddress, InputValidationError } = require("./meteora");
const { resolveDevnetRpcUrl, assertDevnetCluster, verifyDevnetGenesis } = require("./devnet-execution-guard");

const U64_MAX = (1n << 64n) - 1n;

function toRawAmount(value, decimals, label) {
  if (typeof value !== "string" || value.length > 40 || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new InputValidationError(label + " amount is invalid.");
  }
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || (match[2] && match[2].length > decimals)) {
    throw new InputValidationError(label + " amount must be a plain decimal with no more than " + decimals + " decimal places.");
  }
  const whole = BigInt(match[1]);
  const fraction = BigInt(((match[2] || "") + "0".repeat(decimals)).slice(0, decimals) || "0");
  const raw = whole * (10n ** BigInt(decimals)) + fraction;
  if (raw > U64_MAX) throw new InputValidationError(label + " amount exceeds the Solana token limit.");
  return raw.toString();
}

async function simulateDevnetPosition(options = {}) {
  assertDevnetCluster(options.cluster || "devnet");
  const poolAddress = validateAddress(options.poolAddress);
  const rpcUrl = resolveDevnetRpcUrl({ rpcUrl: options.rpcUrl }, options.env || process.env);
  const sdk = options.sdk || require("@meteora-ag/dlmm");
  const web3 = options.web3 || require("@solana/web3.js");
  const BN = options.BN || require("bn.js");
  const DLMM = sdk && (sdk.default || sdk.DLMM || sdk);
  const StrategyType = sdk && sdk.StrategyType;
  if (!DLMM || typeof DLMM.create !== "function" || !StrategyType ||
      !web3 || typeof web3.Connection !== "function" || typeof web3.PublicKey !== "function" ||
      typeof web3.Keypair?.generate !== "function" || typeof BN !== "function") {
    throw new Error("The installed Solana or Meteora SDK exports are incompatible.");
  }
  const strategyName = options.strategy || "Spot";
  if (!["Spot", "Curve", "BidAsk"].includes(strategyName) || StrategyType[strategyName] === undefined) {
    throw new InputValidationError("Choose Spot, Curve or BidAsk as the LP strategy.");
  }
  const { minBinId, maxBinId } = options;
  if (!Number.isSafeInteger(minBinId) || !Number.isSafeInteger(maxBinId) ||
      minBinId > maxBinId || maxBinId - minBinId + 1 > 350) {
    throw new InputValidationError("Choose a valid bin range no wider than 350 bins.");
  }
  let user;
  try { user = new web3.PublicKey(options.userAddress); }
  catch { throw new InputValidationError("Connect a valid Solana wallet first."); }
  if (typeof user.toBase58 !== "function") throw new InputValidationError("Connect a valid Solana wallet first.");
  const connection = options.connection || new web3.Connection(rpcUrl, { commitment: "confirmed" });
  await verifyDevnetGenesis(connection);
  const pool = await DLMM.create(connection, new web3.PublicKey(poolAddress), { cluster: "devnet" });
  if (!pool || !pool.tokenX?.mint?.data || !pool.tokenY?.mint?.data ||
      typeof pool.getActiveBin !== "function" || typeof pool.initializePositionAndAddLiquidityByStrategy !== "function") {
    throw new Error("Meteora could not prepare a position for this pool.");
  }
  const decimalsX = pool.tokenX.mint.data.decimals;
  const decimalsY = pool.tokenY.mint.data.decimals;
  const rawX = toRawAmount(options.amountX, decimalsX, "Token X");
  const rawY = toRawAmount(options.amountY, decimalsY, "Token Y");
  if (BigInt(rawX) === 0n && BigInt(rawY) === 0n) throw new InputValidationError("Enter an amount for at least one pool token.");
  const activeBin = await pool.getActiveBin();
  if (!activeBin || !Number.isSafeInteger(activeBin.binId)) throw new Error("Meteora returned an invalid active bin.");
  if (Math.abs(minBinId - activeBin.binId) > 350 || Math.abs(maxBinId - activeBin.binId) > 350) {
    throw new InputValidationError("The selected bin range must stay within 350 bins of the current active bin.");
  }
  const position = web3.Keypair.generate();
  const transaction = await pool.initializePositionAndAddLiquidityByStrategy({
    positionPubKey: position.publicKey,
    user,
    totalXAmount: new BN(rawX, 10),
    totalYAmount: new BN(rawY, 10),
    strategy: { minBinId, maxBinId, strategyType: StrategyType[strategyName] }
  });
  if (!transaction || typeof transaction.partialSign !== "function" ||
      typeof transaction.serialize !== "function" || typeof transaction.compileMessage !== "function") {
    throw new Error("Meteora returned an unsupported transaction format.");
  }
  const latest = await connection.getLatestBlockhash("confirmed");
  transaction.feePayer = user;
  transaction.recentBlockhash = latest.blockhash;
  transaction.partialSign(position);
  const simulation = await connection.simulateTransaction(transaction, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed"
  });
  if (!simulation || !simulation.value) throw new Error("Solana Devnet returned an invalid simulation response.");
  if (simulation.value.err) {
    const error = new Error("Devnet simulation failed. Check your SOL balance, token balances and pool state.");
    error.code = "SIMULATION_FAILED";
    throw error;
  }
  let feeLamports = null;
  try {
    const fee = await connection.getFeeForMessage(transaction.compileMessage(), "confirmed");
    if (fee && Number.isSafeInteger(fee.value) && fee.value >= 0) feeLamports = fee.value;
  } catch {}
  const serialized = transaction.serialize({ requireAllSignatures: false, verifySignatures: false });
  // Solana's packet limit is 1,232 bytes. Reject oversized payloads before
  // returning anything to a browser wallet for possible approval.
  if (!(serialized instanceof Uint8Array) || serialized.length === 0 || serialized.length > 1232) {
    throw new Error("Prepared Devnet transaction is empty or exceeds Solana's 1,232-byte packet limit.");
  }
  if (typeof latest.blockhash !== "string" || latest.blockhash.length < 32 ||
      !Number.isSafeInteger(latest.lastValidBlockHeight) || latest.lastValidBlockHeight < 0) {
    throw new Error("Solana Devnet returned an invalid transaction lifetime.");
  }
  return Object.freeze({
    cluster: "devnet",
    simulationPassed: true,
    transactionCreated: true,
    transactionSent: false,
    walletMustApprove: true,
    poolAddress,
    userAddress: user.toBase58(),
    positionAddress: position.publicKey.toBase58(),
    minBinId,
    maxBinId,
    strategy: strategyName,
    amountXBaseUnits: rawX,
    amountYBaseUnits: rawY,
    tokenXDecimals: decimalsX,
    tokenYDecimals: decimalsY,
    computeUnitsConsumed: Number.isSafeInteger(simulation.value.unitsConsumed) ? simulation.value.unitsConsumed : null,
    feeLamports,
    blockhash: latest.blockhash,
    lastValidBlockHeight: latest.lastValidBlockHeight,
    transactionBase64: Buffer.from(serialized).toString("base64"),
    warning: "Simulation only. This transaction has not been wallet-approved or broadcast. Rebuild and re-simulate if the blockhash expires."
  });
}

module.exports = { simulateDevnetPosition, toRawAmount };
