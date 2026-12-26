"use strict";
const { fetchDevnetPoolSnapshot } = require("../../lib/openlp/devnet-pool");
const { InputValidationError } = require("../../lib/openlp/meteora");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");
const WINDOW_MS = 60000, LIMIT = 12, MAX_KEYS = 2000;
function createHandler(options = {}) {
  const fetchSnapshot = options.fetchSnapshot || fetchDevnetPoolSnapshot;
  const checkShared = options.checkSharedRateLimit || checkSharedRateLimit;
  const hits = new Map();
  function limited(ip, now = Date.now()) {
    let entry = hits.get(ip);
    if (entry && now - entry.start >= WINDOW_MS) { hits.delete(ip); entry = null; }
    if (!entry) {
      if (hits.size >= MAX_KEYS) {
        for (const [key, value] of hits) if (now - value.start >= WINDOW_MS) hits.delete(key);
        if (hits.size >= MAX_KEYS) return true;
      }
      entry = { start: now, count: 0 }; hits.set(ip, entry);
    }
    if (entry.count >= LIMIT) return true;
    entry.count += 1; return false;
  }
  const handler = async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed." }); }
    const query = req.query || {};
    if (query.address !== undefined && typeof query.address !== "string") {
      return res.status(400).json({ error: "A valid pool address is required." });
    }
    const forwarded = process.env.VERCEL ? req.headers["x-vercel-forwarded-for"] : null;
    const ip = String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128);
    if (limited(ip)) { res.setHeader("Retry-After", "60"); return res.status(429).json({ error: "Too many Devnet pool checks. Wait a minute and try again." }); }
    try {
      if (await checkShared({ namespace: "devnet-pool", identifier: ip, limit: LIMIT, windowMs: WINDOW_MS })) {
        res.setHeader("Retry-After", "60"); return res.status(429).json({ error: "Too many Devnet pool checks. Wait a minute and try again." });
      }
      return res.status(200).json(await fetchSnapshot({ poolAddress: query.address, cluster: "devnet" }));
    } catch (error) {
      if (error instanceof InputValidationError) return res.status(400).json({ error: error.message });
      const code = error && error.code;
      if (code === "INVALID_RPC_URL" || code === "WRONG_CLUSTER" || code === "WRONG_GENESIS") {
        return res.status(503).json({ error: "Devnet verification failed. No LP transaction can be prepared." });
      }
      console.warn(JSON.stringify({ event: "devnet_pool_snapshot_failed", error: error?.name || "Error" }));
      return res.status(503).json({ error: "This pool could not be verified on Solana Devnet." });
    }
  };
  handler.resetRateLimit = () => hits.clear();
  return handler;
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
