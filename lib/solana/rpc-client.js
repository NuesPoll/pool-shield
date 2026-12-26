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

function endpoint(value, label) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 2048) throw new Error(label + " is invalid.");
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error(label + " must be a valid URL."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
    throw new Error(label + " must be HTTPS without embedded credentials or fragments.");
  }
  return parsed.toString();
}

function createRpcClient(options = {}) {
  const providers = [
    endpoint(options.primaryUrl, "Primary RPC URL") && { name: "helius", url: endpoint(options.primaryUrl, "Primary RPC URL") },
    endpoint(options.fallbackUrl, "Fallback RPC URL") && { name: "alchemy", url: endpoint(options.fallbackUrl, "Fallback RPC URL") }
  ].filter(Boolean).map(p => ({ ...p, failures: 0, cooldownUntil: 0, lastSuccessAt: null }));
  if (!providers.length) throw new Error("No Solana RPC provider is configured.");
  const fetchImpl = options.fetchImpl || global.fetch;
  if (typeof fetchImpl !== "function") throw new Error("Fetch is unavailable.");
  const timeoutMs = options.timeoutMs ?? 5000;
  const cooldownMs = options.cooldownMs ?? 15000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000 ||
      !Number.isSafeInteger(cooldownMs) || cooldownMs < 1000 || cooldownMs > 300000) {
    throw new Error("RPC timeout or cooldown is outside the permitted range.");
  }
  async function call(method, params = []) {
    if (!READ_METHODS.has(method)) throw new Error("Only allowlisted read-only RPC methods are permitted.");
    if (!Array.isArray(params)) throw new Error("RPC params must be an array.");
    const available = providers.length === 1 ? providers : providers.filter(p => p.cooldownUntil <= Date.now());
    if (!available.length) throw Object.assign(new Error("All RPC providers are cooling down."), { status: 503 });
    let lastFailure;
    for (const provider of available) {
      const requestId = 1;
      try {
        const response = await fetchImpl(provider.url, {
          method: "POST", redirect: "error",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!response || !response.ok) {
          const status = response?.status || 0;
          if (status === 429 || status >= 500 || status === 0) throw Object.assign(new Error("Provider unavailable."), { retryable: true });
          throw new Error("Solana RPC rejected the request.");
        }
        const body = await response.json();
        if (!body || Array.isArray(body) || body.jsonrpc !== "2.0" || body.id !== requestId || typeof body !== "object") {
          throw Object.assign(new Error("Provider returned an invalid response."), { retryable: true });
        }
        if (body.error) {
          if ([-32005, -32004].includes(body.error.code)) throw Object.assign(new Error("Provider unhealthy."), { retryable: true });
          throw new Error("Solana RPC method failed.");
        }
        if (!Object.hasOwn(body, "result")) throw Object.assign(new Error("Provider omitted result."), { retryable: true });
        provider.failures = 0;
        provider.cooldownUntil = 0;
        provider.lastSuccessAt = Date.now();
        return { result: body.result, provider: provider.name };
      } catch (error) {
        if (!error.retryable && error.name !== "TimeoutError" && error.name !== "TypeError" && error.name !== "SyntaxError" && error.name !== "AbortError") throw error;
        lastFailure = error;
        provider.failures++;
        // A lone provider must remain probeable; cooldown is useful only when a
        // healthy alternate exists, otherwise all subsequent requests would fail closed.
        provider.cooldownUntil = providers.length > 1 ? Date.now() + cooldownMs : 0;
      }
    }
    throw Object.assign(new Error("Solana RPC providers are temporarily unavailable."), { status: 503, cause: lastFailure?.name || "provider_failure" });
  }

  return Object.freeze({
    call,
    health: () => providers.map(p => Object.freeze({
      provider: p.name, state: p.cooldownUntil > Date.now() ? "cooldown" : (p.lastSuccessAt ? "available" : "unknown"),
      failures: p.failures, lastSuccessAt: p.lastSuccessAt
    }))
  });
}

module.exports = { createRpcClient, READ_METHODS };
