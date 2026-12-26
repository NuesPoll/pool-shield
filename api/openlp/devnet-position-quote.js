"use strict";
const { quoteDevnetPosition } = require("../../lib/openlp/devnet-pool");
const { InputValidationError } = require("../../lib/openlp/meteora");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");
const WINDOW_MS = 60000, LIMIT = 8;
function createHandler(options = {}) {
  const quote = options.quote || quoteDevnetPosition;
  const sharedLimit = options.checkSharedRateLimit || checkSharedRateLimit;
  const hits = new Map();
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed." }); }
    const q = req.query || {};
    const integer = value => typeof value === "string" && /^-?\d{1,9}$/.test(value) ? Number(value) : NaN;
    const minBinId = integer(q.minBinId), maxBinId = integer(q.maxBinId);
    if (typeof q.address !== "string" || !Number.isSafeInteger(minBinId) || !Number.isSafeInteger(maxBinId) || typeof q.strategy !== "string") {
      return res.status(400).json({ error: "Pool address, min/max bin IDs and strategy are required." });
    }
    const forwarded = process.env.VERCEL ? req.headers["x-vercel-forwarded-for"] : null;
    const ip = String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128);
    const now = Date.now();
    let entry = hits.get(ip);
    if (entry && now - entry.start >= WINDOW_MS) { hits.delete(ip); entry = null; }
    if (!entry) { entry = { start: now, count: 0 }; hits.set(ip, entry); }
    if (entry.count >= LIMIT) { res.setHeader("Retry-After", "60"); return res.status(429).json({ error: "Too many position quotes. Wait a minute and try again." }); }
    entry.count++;
    try {
      if (await sharedLimit({ namespace: "devnet-position-quote", identifier: ip, limit: LIMIT, windowMs: WINDOW_MS })) {
        res.setHeader("Retry-After", "60"); return res.status(429).json({ error: "Too many position quotes. Wait a minute and try again." });
      }
      return res.status(200).json(await quote({ poolAddress: q.address, minBinId, maxBinId, strategy: q.strategy, cluster: "devnet" }));
    } catch (error) {
      if (error instanceof InputValidationError) return res.status(400).json({ error: error.message });
      const msg = error && typeof error.message === "string" ? error.message : "";
      if (/Choose a valid bin range|Choose Spot|within 350 bins|restricted to Solana Devnet/.test(msg)) return res.status(400).json({ error: msg });
      console.warn(JSON.stringify({ event: "devnet_position_quote_failed", error: error && error.name ? error.name : "Error" }));
      return res.status(503).json({ error: "Unable to estimate this LP position on Devnet." });
    }
  };
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
