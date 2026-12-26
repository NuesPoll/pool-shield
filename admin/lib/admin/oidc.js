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
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) throw new Error(label + " must be an absolute HTTPS URL without credentials, query parameters or fragments.");
  return url.toString();
}

function claimValue(claims, path) {
  return String(path).split(".").reduce((value, key) =>
    value && typeof value === "object" ? value[key] : undefined, claims);
}

function createOidcVerifier(options = {}) {
  const issuer = httpsUrl(options.issuer || "", "OIDC issuer");
  const audience = options.audience;
  const jwksUrl = httpsUrl(options.jwksUrl || "", "OIDC JWKS URL");
  if (new URL(jwksUrl).origin !== new URL(issuer).origin) {
    throw new Error("OIDC JWKS URL must use the configured issuer origin.");
  }
  const fetchImpl = options.fetchImpl || global.fetch;
  const now = options.now || (() => Math.floor(Date.now() / 1000));
  const cacheMs = options.cacheMs ?? 300000;
  const maxTokenBytes = options.maxTokenBytes ?? 16384;
  const roleClaim = options.roleClaim || "roles";
  const mfaClaim = options.mfaClaim || "acr";
  const mfaValue = options.mfaValue || options.mfaAcr || null;
  const accountStatusClaim = options.accountStatusClaim || "account_status";
  const accountActiveValue = options.accountActiveValue || "active";
  const maxTokenAgeSec = options.maxTokenAgeSec ?? 900;
  const maxTokenLifetimeSec = options.maxTokenLifetimeSec ?? 3600;
  if (!audience || typeof audience !== "string") {
    throw new Error("OIDC issuer and audience must be explicitly configured.");
  }
  if (typeof fetchImpl !== "function" || !Number.isSafeInteger(cacheMs) || cacheMs < 1000 || cacheMs > 3600000 ||
      !Number.isSafeInteger(maxTokenAgeSec) || maxTokenAgeSec < 60 || maxTokenAgeSec > 3600 ||
      !Number.isSafeInteger(maxTokenLifetimeSec) || maxTokenLifetimeSec < 60 || maxTokenLifetimeSec > 604800) {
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
    const contentLength = Number(response.headers?.get?.("content-length") || 0);
    if (contentLength > 65536) throw new Error("Identity provider key set is too large.");
    const raw = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
    if (Buffer.byteLength(raw, "utf8") > 65536) throw new Error("Identity provider key set is too large.");
    let document;
    try { document = JSON.parse(raw); } catch { throw new Error("Identity provider returned invalid key data."); }
    if (!document || !Array.isArray(document.keys) || document.keys.length > 32) {
      throw new Error("Identity provider returned an invalid key set.");
    }
    const keyIds = document.keys.map(key => key && key.kid).filter(kid => typeof kid === "string");
    if (new Set(keyIds).size !== keyIds.length) throw new Error("Identity provider returned duplicate signing key identifiers.");
    cachedKeys = document.keys.filter(key =>
      key && (!key.use || key.use === "sig") && (!key.key_ops || key.key_ops.includes("verify")) &&
      typeof key.kid === "string" && key.kid.length <= 256 &&
      ((key.kty === "RSA" && (!key.alg || key.alg === "RS256")) ||
       (key.kty === "EC" && key.crv === "P-256" && (!key.alg || key.alg === "ES256")))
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
    if (!header || header.typ !== "JWT" || !["RS256", "ES256"].includes(header.alg) ||
        typeof header.kid !== "string" || header.crit) {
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
      if (jwk.alg && jwk.alg !== header.alg) throw new Error("Signing algorithm mismatch.");
      const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
      const keyDetails = publicKey.asymmetricKeyDetails || {};
      if (header.alg === "RS256" &&
          (publicKey.asymmetricKeyType !== "rsa" || !Number.isInteger(keyDetails.modulusLength) || keyDetails.modulusLength < 2048)) {
        throw new Error("RSA signing keys must be at least 2048 bits.");
      }
      if (header.alg === "ES256" &&
          (publicKey.asymmetricKeyType !== "ec" || keyDetails.namedCurve !== "prime256v1")) {
        throw new Error("ES256 signing keys must use P-256.");
      }
      const signingInput = Buffer.from(parts[0] + "." + parts[1]);
      const signature = decodePart(parts[2]);
      signatureValid = header.alg === "RS256"
        ? crypto.verify("RSA-SHA256", signingInput, publicKey, signature)
        : crypto.verify("sha256", signingInput, { key: publicKey, dsaEncoding: "ieee-p1363" }, signature);
    } catch { signatureValid = false; }
    if (!signatureValid) throw new Error("Identity token signature is invalid.");

    const current = now();
    const audienceValid = claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.includes(audience));
    if (claims.iss !== issuer || !audienceValid ||
        (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== audience)) {
      throw new Error("Identity token issuer or audience is invalid.");
    }
    if (!Number.isFinite(claims.exp) || claims.exp <= current ||
        !Number.isFinite(claims.iat) || claims.iat > current + 60 ||
        current - claims.iat > maxTokenAgeSec || claims.exp - claims.iat > maxTokenLifetimeSec ||
        (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > current))) {
      throw new Error("Identity token is expired or not yet valid.");
    }
    if (typeof claims.sub !== "string" || !claims.sub.trim()) throw new Error("Identity token subject is missing.");
    const roles = claimValue(claims, roleClaim);
    if (!Array.isArray(roles) || !roles.length || roles.some(role => typeof role !== "string")) {
      throw new Error("Identity token has no valid administrative roles.");
    }
    if (claimValue(claims, accountStatusClaim) !== accountActiveValue) {
      throw new Error("Administrative account is not active.");
    }
    return Object.freeze({
      verified: true,
      subject: claims.sub,
      status: "active",
      roles: Object.freeze([...new Set(roles)]),
      mfaVerified: Boolean(mfaValue && claimValue(claims, mfaClaim) === mfaValue),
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
