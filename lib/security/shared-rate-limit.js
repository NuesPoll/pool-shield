"use strict";

const crypto = require("node:crypto");
const SCRIPT = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n";

function configuration(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || "";
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || "";
  if (!url && !token) return null;
  if (!url || !token) throw new Error("Shared rate-limit configuration is incomplete.");
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error("Shared rate-limit endpoint is invalid."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
    throw new Error("Shared rate-limit endpoint must use HTTPS without embedded credentials.");
  }
  return { url: parsed.toString(), token };
}

/**
 * Returns null when shared Redis is not configured, otherwise returns whether
 * the identifier has exceeded its distributed fixed-window quota.
 */
async function checkSharedRateLimit(options = {}) {
  const env = options.env || process.env;
  const config = configuration(env);
  if (!config) return null;
  const namespace = String(options.namespace || "");
  const identifier = String(options.identifier || "");
  const limit = options.limit;
  const windowMs = options.windowMs;
  if (!/^[a-z0-9:_-]{1,80}$/i.test(namespace) ||
      !identifier || identifier.length > 256 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100000 ||
      !Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 3600000) {
    throw new Error("Shared rate-limit parameters are invalid.");
  }
  const digest = crypto.createHash("sha256").update(identifier).digest("hex");
  const key = "pool-shield:rate:" + namespace + ":" + digest;
  const fetchImpl = options.fetchImpl || global.fetch;
  if (typeof fetchImpl !== "function") throw new Error("Shared rate-limit transport is unavailable.");
  const response = await fetchImpl(config.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", SCRIPT, 1, key, windowMs]),
    signal: AbortSignal.timeout(options.timeoutMs || 2500),
    redirect: "error"
  });
  if (!response || !response.ok) throw new Error("Shared rate-limit service is unavailable.");
  const data = await response.json();
  const count = data && Number(data.result);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Shared rate-limit service returned an invalid counter.");
  return count > limit;
}

module.exports = { checkSharedRateLimit, configuration };
