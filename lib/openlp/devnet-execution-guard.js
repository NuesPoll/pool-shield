"use strict";

const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const DEFAULT_DEVNET_RPC_URL = "https://api.devnet.solana.com";

class DevnetExecutionError extends Error {
  constructor(message, code = "DEVNET_EXECUTION_BLOCKED") {
    super(message);
    this.name = "DevnetExecutionError";
    this.code = code;
  }
}

function resolveDevnetRpcUrl(options = {}, env = process.env) {
  const candidate = options.rpcUrl || env.SOLANA_DEVNET_RPC_URL || DEFAULT_DEVNET_RPC_URL;
  if (typeof candidate !== "string" || candidate.length > 2048) {
    throw new DevnetExecutionError("A valid HTTPS Solana Devnet RPC endpoint is required.", "INVALID_RPC_URL");
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new DevnetExecutionError("The configured Solana Devnet RPC endpoint is invalid.", "INVALID_RPC_URL");
  }

  if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.hash) {
    throw new DevnetExecutionError("The Solana Devnet RPC endpoint must use HTTPS without embedded credentials or fragments.", "INVALID_RPC_URL");
  }

  return url.toString();
}

function assertDevnetCluster(cluster) {
  if (cluster !== "devnet") {
    throw new DevnetExecutionError("LP transaction execution is restricted to Solana Devnet.", "WRONG_CLUSTER");
  }
  return "devnet";
}

async function verifyDevnetGenesis(connection) {
  if (!connection || typeof connection.getGenesisHash !== "function") {
    throw new DevnetExecutionError("A Solana connection is required to verify the Devnet network.", "GENESIS_CHECK_UNAVAILABLE");
  }

  let genesisHash;
  try {
    genesisHash = await connection.getGenesisHash();
  } catch {
    throw new DevnetExecutionError("Unable to verify the Solana network. No LP transaction may be prepared.", "GENESIS_CHECK_FAILED");
  }

  if (genesisHash !== DEVNET_GENESIS_HASH) {
    throw new DevnetExecutionError("The RPC endpoint is not connected to Solana Devnet. LP execution is blocked.", "WRONG_GENESIS");
  }

  return Object.freeze({ cluster: "devnet", genesisHash });
}

module.exports = {
  DEVNET_GENESIS_HASH,
  DEFAULT_DEVNET_RPC_URL,
  DevnetExecutionError,
  resolveDevnetRpcUrl,
  assertDevnetCluster,
  verifyDevnetGenesis
};
