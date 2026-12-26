"use strict";
const { simulateDevnetPosition } = require("../../lib/openlp/devnet-position");
const { InputValidationError } = require("../../lib/openlp/meteora");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");
const WINDOW_MS = 60000, LIMIT = 3, MAX_KEYS = 2000;
function createHandler(options = {}) {
  const simulate = options.simulate || simulateDevnetPosition;
  const sharedLimit = options.checkSharedRateLimit || checkSharedRateLimit;
  const hits = new Map();
  function limited(ip, now = Date.now()) {
    let entry = hits.get(ip);
    if (entry && now - entry.start >= WINDOW_MS) { hits.delete(ip); entry = null; }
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
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Method not allowed." }); }
    const body = req.body || {};
    const requiredStrings = ["address", "userAddress", "amountX", "amountY", "strategy"];
    if (requiredStrings.some(key => typeof body[key] !== "string" || !body[key].trim()) ||
        body.address.length > 64 || body.userAddress.length > 64 ||
        body.amountX.length > 40 || body.amountY.length > 40 || body.strategy.length > 16 ||
        !Number.isSafeInteger(body.minBinId) || !Number.isSafeInteger(body.maxBinId) ||
        body.minBinId > body.maxBinId || body.maxBinId - body.minBinId + 1 > 350) {
      return res.status(400).json({ error: "Pool, wallet, valid token amounts, strategy and a bin range no wider than 350 bins are required." });
    }
    const forwarded = process.env.VERCEL ? req.headers["x-vercel-forwarded-for"] : null;
    const ip = String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128);
    if (limited(ip)) { res.setHeader("Retry-After", "60"); return res.status(429).json({ error: "Too many simulations. Wait a minute and try again." }); }
    try {
      if (await sharedLimit({ namespace: "devnet-position-simulation", identifier: ip, limit: LIMIT, windowMs: WINDOW_MS })) {
        res.setHeader("Retry-After", "60"); return res.status(429).json({ error: "Too many simulations. Wait a minute and try again." });
      }
      const result = await simulate({
        poolAddress: body.address, userAddress: body.userAddress,
        amountX: body.amountX, amountY: body.amountY,
        minBinId: body.minBinId, maxBinId: body.maxBinId,
        strategy: body.strategy, cluster: "devnet"
      });
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof InputValidationError) return res.status(400).json({ error: error.message });
      if (error && error.code === "SIMULATION_FAILED") return res.status(422).json({ error: error.message });
      console.warn(JSON.stringify({ event: "devnet_position_simulation_failed", error: error && error.name ? error.name : "Error" }));
      return res.status(503).json({ error: "Unable to prepare this LP position on Devnet." });
    }
  };
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
