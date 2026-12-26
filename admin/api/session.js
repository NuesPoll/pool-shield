"use strict";

const { createOidcVerifier, bearerToken } = require("../lib/admin/oidc");
const { authorizeAdmin } = require("../lib/admin/authorization");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");
const SESSION_LIMIT = 20;
const SESSION_WINDOW_MS = 60000;

function createSessionHandler(options = {}) {
  const env = options.env || process.env;
  let verifier = options.verifier || null;
  if (!verifier) {
    try {
      verifier = createOidcVerifier({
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
    } catch {
      verifier = null;
    }
  }

  return async function adminSessionHandler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Authorization");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (!verifier) {
      return res.status(503).json({ error: "Admin identity provider is not configured." });
    }
    const forwarded = process.env.VERCEL ? req.headers["x-vercel-forwarded-for"] : null;
    const identifier = String(forwarded || req.socket?.remoteAddress || "unknown")
      .split(",")[0].trim().slice(0, 128);
    let rateLimited;
    try {
      rateLimited = await (options.checkSharedRateLimit || checkSharedRateLimit)({
        env,
        namespace: "admin-session",
        identifier,
        limit: SESSION_LIMIT,
        windowMs: SESSION_WINDOW_MS
      });
    } catch {
      return res.status(503).json({ error: "Admin request protection is temporarily unavailable." });
    }
    if (rateLimited === true) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many sign-in verification requests. Wait a minute and try again." });
    }
    if (rateLimited !== false) {
      return res.status(503).json({ error: "Admin request protection is not configured." });
    }
    const token = bearerToken(req);
    if (!token) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return res.status(401).json({ error: "Authentication required." });
    }
    let principal;
    try {
      principal = await verifier.verify(token);
    } catch {
      res.setHeader("WWW-Authenticate", "Bearer error=\"invalid_token\"");
      return res.status(401).json({ error: "Authentication could not be verified." });
    }
    const decision = authorizeAdmin(principal, "platform:read");
    if (!decision.allowed) {
      return res.status(403).json({ error: "Administrative access denied." });
    }
    return res.status(200).json({
      authenticated: true,
      subject: principal.subject,
      roles: principal.roles,
      mfaVerified: principal.mfaVerified
    });
  };
}

const handler = createSessionHandler();
handler.createSessionHandler = createSessionHandler;
module.exports = handler;
