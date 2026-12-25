"use strict";

const READ_METHODS = new Set([
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockProduction",
  "getBlockTime", "getBlocks", "getBlocksWithLimit", "getClusterNodes", "getEpochInfo",
  "getEpochSchedule", "getFeeForMessage", "getFirstAvailableBlock", "getGenesisHash",
  "getHealth", "getHighestSnapshotSlot", "getIdentity", "getInflationGovernor",
  "getInflationRate", "getLargestAccounts", "getLatestBlockhash", "getLeaderSchedule",
  "getMaxRetransmitSlot", "getMaxShredInsertSlot", "getMinimumBalanceForRentExemption",
  "getMultipleAccounts", "getProgramAccounts", "getRecentPerformanceSamples",
  "getRecentPrioritizationFees", "getSignatureStatuses", "getSignaturesForAddress",
  "getSlot", "getSlotLeader", "getStakeActivation", "getStakeMinimumDelegation",
  "getSupply", "getTokenAccountBalance", "getTokenAccountsByDelegate",
  "getTokenAccountsByOwner", "getTokenLargestAccounts", "getTokenSupply",
  "getTransaction", "getTransactionCount", "getVersion", "getVoteAccounts",
  "isBlockhashValid"
]);

function configuredEndpoint(value, name) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 2048) throw new Error(name + " is invalid.");
  let url;
  try { url = new URL(value); } catch { throw new Error(name + " must be a valid URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new Error(name + " must be an HTTPS endpoint without embedded credentials or fragments.");
  }
  return url.toString();
}

function createRpcClient(options = {}) {
  const primaryUrl = configuredEndpoint(options.primaryUrl, "Primary Solana RPC URL");
  const fallbackUrl = configuredEndpoint(options.fallbackUrl, "Fallback Solana RPC URL");
  if (!primaryUrl && !fallbackUrl) throw new Error("No Solana RPC provider is configured.");
  const fetchImpl = options.fetchImpl || global.fetch;
  if (typeof fetchImpl !== "function") throw new Error("Fetch is not available in this runtime.");
  const timeoutMs = options.timeoutMs === undefined ? 5000 : options.timeoutMs;
  const cooldownMs = options.cooldownMs === undefined ? 15000 : options.cooldownMs;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new Error("RPC timeout is outside the permitted range.");
  if (!Number.isSafeInteger(cooldownMs) || cooldownMs < 1000 || cooldownMs > 300000) throw new Error("RPC cooldown is outside the permitted range.");

  let nextId = 1;
  const providers = [
    primaryUrl && { name: "helius", url: primaryUrl },
    fallbackUrl && { name: "alchemy", url: fallbackUrl }
  ].filter(Boolean).map(provider => ({ ...provider, failures: 0, cooldownUntil: 0, lastSuccessAt: null, lastFailureAt: null, lastFailure: null }));

  function health(now = Date.now()) {
    return providers.map(provider => Object.freeze({
      provider: provider.name,
      configured: true,
      state: provider.cooldownUntil > now ? "cooldown" : (provider.lastSuccessAt ? "available" : "unknown"),
      failures: provider.failures,
      lastSuccessAt: provider.lastSuccessAt,
      lastFailureAt: provider.lastFailureAt,
      lastFailure: provider.lastFailure
    }));
  }

  async function request(provider, method, params) {
    const id = nextId++;
    let response;
    try {
      response = await fetchImpl(provider.url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error"
      });
    } catch (error) {
      const failure = error && error.name === "TimeoutError" ? "timeout" : "network";
      throw Object.assign(new Error("RPC provider transport failed."), { providerFailure: failure });
    }
    if (!response || !response.ok) {
      const status = response && Number.isInteger(response.status) ? response.status : 0;
      if (status === 429 || status >= 500 || status === 0) {
        throw Object.assign(new Error("RPC provider is temporarily unavailable."), { providerFailure: status === 429 ? "rate_limited" : "http_unavailable" });
      }
      throw new Error("Solana RPC rejected the request.");
    }
    let body;
    try { body = await response.json(); } catch {
      throw Object.assign(new Error("RPC provider returned invalid JSON."), { providerFailure: "invalid_response" });
    }
    if (!body || typeof body !== "object" || Array.isArray(body) || body.id !== id) {
      throw Object.assign(new Error("RPC provider returned an invalid response envelope."), { providerFailure: "invalid_response" });
    }
    if (body.error) {
      const code = Number.isInteger(body.error.code) ? body.error.code : null;
      if (code === -32005 || code === -32004) {
        throw Object.assign(new Error("RPC provider is temporarily rate-limited or unhealthy."), { providerFailure: code === -32005 ? "rate_limited" : "node_unhealthy" });
      }
      // Invalid params, unsupported methods and on-chain errors are not provider outages.
      throw new Error("Solana RPC method failed.");
    }
    if (!Object.prototype.hasOwnProperty.call(body, "result")) {
      throw Object.assign(new Error("RPC provider omitted the result field."), { providerFailure: "invalid_response" });
    }
    return body.result;
  }

  async function call(method, params = []) {
    if (!READ_METHODS.has(method)) throw new Error("Only explicitly supported read-only Solana RPC methods are permitted.");
    if (!Array.isArray(params)) throw new Error("RPC params must be an array.");
    const now = Date.now();
    const ordered = providers.map((provider, index) => ({ provider, index }))
      .filter(item => item.provider.cooldownUntil <= now)
      .sort((a, b) => a.index - b.index);
    if (ordered.length === 0) throw new Error("All configured Solana RPC providers are cooling down.");

    let lastError;
    for (const item of ordered) {
      const provider = item.provider;
      try {
        const result = await request(provider, method, params);
        provider.failures = 0;
        provider.cooldownUntil = 0;
        provider.lastSuccessAt = Date.now();
        provider.lastFailure = null;
        return Object.freeze({ result, provider: provider.name, observedAt: new Date().toISOString() });
      } catch (error) {
        lastError = error;
        if (!error.providerFailure) throw error;
        provider.failures += 1;
        provider.lastFailureAt = Date.now();
        provider.lastFailure = error.providerFailure;
        provider.cooldownUntil = Date.now() + cooldownMs;
      }
    }
    throw Object.assign(new Error("Solana RPC providers are temporarily unavailable."), {
      status: 503,
      cause: lastError && lastError.providerFailure
    });
  }

  return Object.freeze({ call, health });
}

function createRpcClientFromEnv(options = {}) {
  return createRpcClient({
    primaryUrl: process.env.HELIUS_RPC_URL || process.env.SOLANA_RPC_URL,
    fallbackUrl: process.env.ALCHEMY_RPC_URL,
    ...options
  });
}

module.exports = { createRpcClient, createRpcClientFromEnv, READ_METHODS };
