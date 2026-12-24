"use strict";

const { listPools, getPool, getPoolHistory, InputValidationError } = require("../../lib/openlp/meteora");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const q = req.query || {};
    if (typeof q.address === "string" && q.address) {
      if (q.view === "ohlcv" || q.view === "volume-history") {
        const kind = q.view === "ohlcv" ? "ohlcv" : "volume/history";
        const result = await getPoolHistory(q.address, kind, {
          resolution: q.resolution,
          from: q.from,
          to: q.to,
          limit: q.limit,
          type: q.type
        });
        return res.status(200).json(result);
      }
      if (q.view && q.view !== "pool") {
        return res.status(400).json({ error: "Unsupported pool view." });
      }
      const result = await getPool(q.address);
      return res.status(200).json(result);
    }
    if (q.view) return res.status(400).json({ error: "A pool address is required for this view." });
    const result = await listPools({
      page: q.page,
      pageSize: q.pageSize,
      query: q.query,
      sortBy: q.sortBy,
      filterBy: q.filterBy
    });
    return res.status(200).json(result);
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
