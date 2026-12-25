"use strict";

const crypto = require("node:crypto");

function decodePart(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Malformed identity token.");
  return Buffer.from(value, "base64url");
}

function parseJsonPart(value) {
  try { return JSON.parse(decodePart(value).toString("utf8")); }
  catch { throw new Error("Malformed identity token."); }
}

function httpsUrl(value, label) {
  let url;
  try { url = new URL(value); } catch { throw new Error(label + " must be a valid URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error(label + " must be an HTTPS URL.");
  return url.toString();
}

function createOidcVerifier(options = {}) {
  const issuer = String(options.issuer || "").replace(/\/$/, "");
  const audience = options.audience;
  const jwksUrl = httpsUrl(options.jwksUrl || "", "OIDC JWKS URL");
  const fetchImpl = options.fetchImpl || global.fetch;
  const now = options.now || (() => Math.floor(Date.now() / 1000));
  const cacheMs = options.cacheMs ?? 300000;
  const maxTokenBytes = options.maxTokenBytes ?? 16384;
  const roleClaim = options.roleClaim || "roles";
  const mfaAcr = options.mfaAcr || null;
  if (!issuer || !/^https:\/\//.test(issuer) || !audience || typeof audience !== "string" || !issuer.startsWith("https://")) {
    throw new Error("OIDC issuer and audience must be explicitly configured.");
  }
  if (typeof fetchImpl !== "function" || !Number.isSafeInteger(cacheMs) || cacheMs < 1000 || cacheMs > 3600000) {
    throw new Error("Invalid OIDC verifier configuration.");
  }
  let cachedKeys = null;
  let expiresAt = 0;

  async function keys(force = false) {
    if (!force && cachedKeys && Date.now() < expiresAt) return cachedKeys;
    const response = await fetchImpl(jwksUrl, {
      method: "GET", headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000), redirect: "error"
    });
    if (!response.ok) throw new Error("Identity provider keys are temporarily unavailable.");
    const document = await response.json();
    if (!document || !Array.isArray(document.keys) || document.keys.length > 32) {
      throw new Error("Identity provider returned an invalid key set.");
    }
    cachedKeys = document.keys.filter(key =>
      key && key.kty === "RSA" && key.use !== "enc" &&
      (!key.alg || key.alg === "RS256") && typeof key.kid === "string"
    );
    if (!cachedKeys.length) throw new Error("Identity provider has no supported signing keys.");
    expiresAt = Date.now() + cacheMs;
    return cachedKeys;
  }

  async function verify(token) {
    if (typeof token !== "string" || Buffer.byteLength(token, "utf8") > maxTokenBytes) throw new Error("Missing or oversized identity token.");
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Malformed identity token.");
    const header = parseJsonPart(parts[0]);
    const claims = parseJsonPart(parts[1]);
    if (!header || header.alg !== "RS256" || typeof header.kid !== "string" || header.crit) {
      throw new Error("Unsupported identity token signing algorithm.");
    }
    let candidates = await keys();
    let jwk = candidates.find(key => key.kid === header.kid);
    if (!jwk) {
      candidates = await keys(true);
      jwk = candidates.find(key => key.kid === header.kid);
    }
    if (!jwk) throw new Error("Identity token signing key was not found.");
    let signatureValid = false;
    try {
      const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
      signatureValid = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), publicKey, decodePart(parts[2]));
    } catch { signatureValid = false; }
    if (!signatureValid) throw new Error("Identity token signature is invalid.");

    const current = now();
    if (claims.iss !== issuer || !(claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.includes(audience)))) {
      throw new Error("Identity token issuer or audience is invalid.");
    }
    if (!Number.isFinite(claims.exp) || claims.exp <= current ||
        (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > current)) ||
        (claims.iat !== undefined && (!Number.isFinite(claims.iat) || claims.iat > current + 60))) {
      throw new Error("Identity token is expired or not yet valid.");
    }
    if (typeof claims.sub !== "string" || !claims.sub.trim()) throw new Error("Identity token subject is missing.");
    const roles = claims[roleClaim];
    if (!Array.isArray(roles) || !roles.length || roles.some(role => typeof role !== "string")) {
      throw new Error("Identity token has no valid administrative roles.");
    }
    if (claims.account_status !== undefined && claims.account_status !== "active") {
      throw new Error("Administrative account is not active.");
    }
    return Object.freeze({
      verified: true,
      subject: claims.sub,
      status: "active",
      roles: Object.freeze([...new Set(roles)]),
      mfaVerified: Boolean(mfaAcr && claims.acr === mfaAcr),
      issuer: claims.iss,
      tokenId: typeof claims.jti === "string" ? claims.jti : null
    });
  }

  return Object.freeze({ verify, clearCache: () => { cachedKeys = null; expiresAt = 0; } });
}

function bearerToken(request) {
  const value = request && request.headers && request.headers.authorization;
  if (typeof value !== "string" || !/^Bearer [A-Za-z0-9_.-]+$/.test(value)) return null;
  return value.slice(7);
}

module.exports = { createOidcVerifier, bearerToken };
