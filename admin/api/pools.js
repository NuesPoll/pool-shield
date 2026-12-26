"use strict";

const { createOidcVerifier } = require("../lib/admin/oidc");
const { createAdminGuard } = require("../lib/admin/route-guard");

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function first(object, keys) {
  for (const key of keys) {
    const value = object && object[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
}

function metric(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) value = value["24h"];
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function safeText(value, maxLength, fallback = null) {
  if (typeof value !== "string") return fallback;
  const clean = value.trim();
  return clean && clean.length <= maxLength && !/[\u0000-\u001f]/.test(clean) ? clean : fallback;
}

async function readBoundedBody(response, maxBytes) {
  const reader = response.body && typeof response.body.getReader === "function"
    ? response.body.getReader() : null;
  if (!reader) {
    const raw = await response.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new Error("Upstream pool response too large.");
    return raw;
  }
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      const chunk = Buffer.from(item.value);
      total += chunk.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Upstream pool response too large.");
      }
      chunks.push(chunk);
    }
  } finally {
    if (typeof reader.releaseLock === "function") reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

function normalizePool(pool) {
  if (!pool || typeof pool !== "object" || Array.isArray(pool)) return null;
  const rawAddress = first(pool, ["address", "pool_address", "public_key", "poolAddress"]);
  const address = typeof rawAddress === "string" && ADDRESS_RE.test(rawAddress) ? rawAddress : null;
  return {
    address,
    name: safeText(first(pool, ["name", "pool_name", "pair_name", "token_pair"]), 120, "Meteora DLMM pool"),
    symbol: safeText(first(pool, ["symbol", "pair_symbol"]), 48),
    liquidityUsd: metric(first(pool, ["liquidity", "liquidity_usd", "liquidityUsd", "tvl", "tvl_usd"])),
    volume24hUsd: metric(first(pool, ["volume_24h", "volume24h", "volume", "trade_volume_24h"])),
    fees24hUsd: metric(first(pool, ["fee_24h", "fees_24h", "fees24h", "fee_volume_24h", "fees"]))
  };
}

function resolvePublicPoolsUrl(env) {
  const configured = env.PUBLIC_POOL_API_ORIGIN;
  if (typeof configured !== "string" || !configured.trim()) throw new Error("Public pool API origin is not configured.");
  const parsed = new URL(configured);
  const host = parsed.hostname.toLowerCase();
  const validHost = host === "pool-shield-lautech.vercel.app" ||
    (host.startsWith("pool-shield-lautech-") && host.endsWith(".vercel.app"));
  if (parsed.protocol !== "https:" || !validHost || parsed.username || parsed.password ||
      parsed.port || (parsed.pathname !== "" && parsed.pathname !== "/") ||
      parsed.search || parsed.hash) {
    throw new Error("Public pool API origin is invalid.");
  }
  return new URL("/api/openlp/pools?page=1&pageSize=25&sortBy=volume", parsed.origin).toString();
}

function createPoolsHandler(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || global.fetch;
  let requirePermission = options.requirePermission || null;
  if (!requirePermission) {
    try {
      const verifier = options.verifier || createOidcVerifier({
        issuer: env.ADMIN_OIDC_ISSUER,
        audience: env.ADMIN_OIDC_AUDIENCE,
        jwksUrl: env.ADMIN_OIDC_JWKS_URL,
        roleClaim: env.ADMIN_OIDC_ROLE_CLAIM,
        accountStatusClaim: env.ADMIN_OIDC_ACCOUNT_STATUS_CLAIM,
        accountActiveValue: env.ADMIN_OIDC_ACTIVE_VALUE,
        mfaClaim: env.ADMIN_OIDC_MFA_CLAIM,
        mfaValue: env.ADMIN_OIDC_MFA_VALUE,
        maxTokenAgeSec: env.ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS ? Number(env.ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS) : undefined
      });
      requirePermission = createAdminGuard(verifier);
    } catch {
      requirePermission = null;
    }
  }

  return async function adminPoolsHandler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Authorization");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (req.url && new URL(req.url, "https://admin.pool-shield.invalid").search) {
      return res.status(400).json({ error: "Pool query parameters are not supported." });
    }
    if (!requirePermission) return res.status(503).json({ error: "Admin identity provider is not configured." });
    const principal = await requirePermission(req, res, "pools:read");
    if (!principal) return;
    if (typeof fetchImpl !== "function") return res.status(503).json({ error: "Pool data service is unavailable." });

    try {
      const upstreamUrl = resolvePublicPoolsUrl(env);
      const upstream = await fetchImpl(upstreamUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000)
      });
      const length = Number(upstream.headers && upstream.headers.get && upstream.headers.get("content-length") || 0);
      if (!upstream.ok || length > 1_500_000) throw new Error("Upstream pool service unavailable.");
      const raw = await readBoundedBody(upstream, 1_500_000);
      const payload = JSON.parse(raw);
      if (!payload || !Array.isArray(payload.data) || payload.data.length > 25) {
        throw new Error("Upstream pool response invalid.");
      }
      const observedAt = typeof payload.observedAt === "string" && Number.isFinite(Date.parse(payload.observedAt))
        ? new Date(payload.observedAt).toISOString() : null;
      return res.status(200).json({
        source: "pool-shield-public-api",
        observedAt,
        total: Number.isFinite(payload.total) && payload.total >= 0 ? payload.total : null,
        data: payload.data.map(normalizePool).filter(Boolean)
      });
    } catch {
      return res.status(503).json({ error: "Pool data is temporarily unavailable. The public data service could not be verified." });
    }
  };
}

const handler = createPoolsHandler();
handler.createPoolsHandler = createPoolsHandler;
handler.normalizePool = normalizePool;
handler.resolvePublicPoolsUrl = resolvePublicPoolsUrl;
handler.readBoundedBody = readBoundedBody;
module.exports = handler;
