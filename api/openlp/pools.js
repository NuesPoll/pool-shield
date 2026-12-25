"use strict";

const {
  listPools, getPool, getPoolHistory, listPoolGroups, getPoolGroup,
  getProtocolMetrics, InputValidationError
} = require("../../lib/openlp/meteora");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");

const hits = new Map();
const WINDOW_MS = 60_000;
const LIMIT = 60;
const MAX_KEYS = 5_000;

function isRateLimited(ip, now = Date.now()) {
  let entry = hits.get(ip);
  if (entry && now - entry.start >= WINDOW_MS) {
    hits.delete(ip);
    entry = null;
  }
  if (!entry) {
    if (hits.size >= MAX_KEYS) {
      for (const [key, value] of hits) {
        if (now - value.start >= WINDOW_MS) hits.delete(key);
      }
      if (hits.size >= MAX_KEYS) return true;
    }
    entry = { start: now, count: 0 };
    hits.set(ip, entry);
  }
  if (entry.count >= LIMIT) return true;
  entry.count += 1;
  return false;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const q = req.query || {};
  const scalarKeys = ["address", "view", "resolution", "from", "to", "page", "pageSize", "query", "sortBy", "filterBy", "group"];
  for (const key of scalarKeys) {
    if (q[key] !== undefined && typeof q[key] !== "string") {
      return res.status(400).json({ error: "Invalid " + key + " parameter." });
    }
  }

  const forwarded = process.env.VERCEL ? req.headers["x-vercel-forwarded-for"] : null;
  const ip = String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128);
  if (isRateLimited(ip)) {
    res.setHeader("Retry-After", "60");
    return res.status(429).json({ error: "Too many pool-data requests. Wait a minute and try again." });
  }

  try {
    if (await checkSharedRateLimit({ namespace: "pools", identifier: ip, limit: LIMIT, windowMs: WINDOW_MS })) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many pool-data requests. Wait a minute and try again." });
    }
    if (q.view === "protocol-metrics") {
      return res.status(200).json(await getProtocolMetrics());
    }
    if (q.view === "groups") {
      return res.status(200).json(await listPoolGroups({ page: q.page, pageSize: q.pageSize }));
    }
    if (q.view === "group") {
      if (!q.group) return res.status(400).json({ error: "A lexical-order token pair is required for this view." });
      return res.status(200).json(await getPoolGroup(q.group));
    }
    if (q.address) {
      if (q.view === "ohlcv" || q.view === "volume-history") {
        const kind = q.view === "ohlcv" ? "ohlcv" : "volume/history";
        return res.status(200).json(await getPoolHistory(q.address, kind, {
          resolution: q.resolution, from: q.from, to: q.to
        }));
      }
      if (q.view && q.view !== "pool") {
        return res.status(400).json({ error: "Unsupported pool view." });
      }
      return res.status(200).json(await getPool(q.address));
    }
    if (q.view) return res.status(400).json({ error: "This view requires its documented identifier." });
    return res.status(200).json(await listPools({
      page: q.page, pageSize: q.pageSize, query: q.query,
      sortBy: q.sortBy, filterBy: q.filterBy
    }));
  } catch (error) {
    const clientError = error instanceof InputValidationError;
    const status = clientError ? 400 : (error.status === 404 ? 404 : 503);
    console.warn(JSON.stringify({
      event: "openlp_meteora_read_failed",
      status,
      error: error.name || "Error"
    }));
    return res.status(status).json({
      error: clientError ? error.message : "Meteora pool data is temporarily unavailable."
    });
  }
};

module.exports._test = { isRateLimited, resetRateLimit: () => hits.clear() };
