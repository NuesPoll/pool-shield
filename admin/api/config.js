"use strict";
module.exports = function adminPublicConfig(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const supabaseUrl = process.env.ADMIN_SUPABASE_URL;
  const publishableKey = process.env.ADMIN_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    return res.status(503).json({ error: "Admin sign-in is not configured." });
  }
  let parsed;
  try { parsed = new URL(supabaseUrl); } catch { return res.status(503).json({ error: "Admin sign-in is not configured." }); }
  if (parsed.protocol !== "https:" || parsed.hostname !== "chmcffyffulijnsgcnzd.supabase.co" ||
      parsed.pathname !== "" && parsed.pathname !== "/") {
    return res.status(503).json({ error: "Admin identity configuration is invalid." });
  }
  return res.status(200).json({ supabaseUrl: parsed.origin, publishableKey });
};
