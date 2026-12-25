"use strict";

const { fetchDlmmBinWindow } = require("../../lib/openlp/dlmm-client");
const { validateAddress, InputValidationError } = require("../../lib/openlp/meteora");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");

const WINDOW_MS = 60_000;
const LIMIT = 20;
const MAX_KEYS = 2_000;

function parseCount(value, name) {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,2})$/.test(value)) {
    throw new InputValidationError(name + " must be an integer between 0 and 350.");
  }
  const count = Number(value);
  if (count > 350) throw new InputValidationError(name + " must be an integer between 0 and 350.");
  return count;
}

function createHandler(options = {}) {
  const hits = new Map();
  const fetchWindow = options.fetchDlmmBinWindowImpl || fetchDlmmBinWindow;
  const checkShared = options.checkSharedRateLimitImpl || checkSharedRateLimit;

  function limited(ip, now = Date.now()) {
    let entry = hits.get(ip);
    if (entry && now - entry.start >= WINDOW_MS) {
      hits.delete(ip);
      entry = null;
    }
    if (!entry) {
      if (hits.size >= MAX_KEYS) {
        for (const [key, value] of hits) if (now - value.start >= WINDOW_MS) hits.delete(key);
        if (hits.size >= MAX_KEYS) return true;
      }
      entry = { start: now, count: 0 };
      hits.set(ip, entry);
    }
    if (entry.count >= LIMIT) return true;
    entry.count += 1;
    return false;
  }

  return async function binWindowHandler(req, res) {
    res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=20");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    const q = req.query || {};
    for (const key of ["address", "leftBins", "rightBins"]) {
      if (q[key] !== undefined && typeof q[key] !== "string") {
        return res.status(400).json({ error: "Invalid " + key + " parameter." });
      }
    }
    const forwarded = process.env.VERCEL ? req.headers["x-vercel-forwarded-for"] : null;
    const ip = String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128);
    if (limited(ip)) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many DLMM bin reads. Wait a minute and try again." });
    }
    try {
      const address = validateAddress(q.address);
      const leftBins = parseCount(q.leftBins, "leftBins");
      const rightBins = parseCount(q.rightBins, "rightBins");
      if (leftBins + rightBins === 0) {
        throw new InputValidationError("At least one side of the active-bin window must be requested.");
      }
      if (await checkShared({ namespace: "bin-window", identifier: ip, limit: LIMIT, windowMs: WINDOW_MS })) {\n        res.setHeader("Retry-After", "60");\n        return res.status(429).json({ error: "Too many DLMM bin reads. Wait a minute and try again." });\n      }\n      const snapshot = await fetchWindow({ poolAddress: address, leftBins, rightBins });
      return res.status(200).json(snapshot);
    } catch (error) {
      if (error instanceof InputValidationError) {
        return res.status(400).json({ error: error.message });
      }
      console.warn(JSON.stringify({
        event: "openlp_bin_window_read_failed",
        error: error.name || "Error"
      }));
      return res.status(503).json({ error: "DLMM bin data is temporarily unavailable or not configured." });
    }
  };
}

const handler = createHandler();
handler.createHandler = createHandler;
module.exports = handler;
