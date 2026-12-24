"use strict";

const { listPools, getPool } = require("../../lib/openlp/meteora");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const q = req.query || {};
    if (typeof q.address === "string" && q.address) {
      const result = await getPool(q.address);
      return res.status(200).json(result);
    }
    const result = await listPools({
      page: q.page,
      pageSize: q.pageSize,
      query: q.query,
      sortBy: q.sortBy,
      filterBy: q.filterBy
    });
    return res.status(200).json(result);
  } catch (error) {
    const clientError = error instanceof TypeError;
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
