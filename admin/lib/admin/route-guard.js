"use strict";

const { bearerToken } = require("./oidc");
const { authorizeAdmin } = require("./authorization");

/**
 * Fail-closed server-side guard for admin API handlers.
 * Construct the verifier once per server process. Never accept principal,
 * role, MFA, or identity values from request bodies or arbitrary headers.
 */
function createAdminGuard(verifier) {
  if (!verifier || typeof verifier.verify !== "function") throw new TypeError("A trusted OIDC verifier is required.");
  return async function requirePermission(request, response, permission) {
    const token = bearerToken(request);
    if (!token) {
      response.setHeader("WWW-Authenticate", "Bearer");
      response.status(401).json({ error: "Authentication required." });
      return null;
    }
    let principal;
    try { principal = await verifier.verify(token); }
    catch {
      response.setHeader("WWW-Authenticate", "Bearer error=\"invalid_token\"");
      response.status(401).json({ error: "Authentication could not be verified." });
      return null;
    }
    const decision = authorizeAdmin(principal, permission);
    if (!decision.allowed) {
      const status = decision.reason === "mfa_required" ? 403 : 403;
      response.status(status).json({
        error: decision.reason === "mfa_required" ? "Multi-factor authentication is required." : "Permission denied.",
        code: decision.reason
      });
      return null;
    }
    return principal;
  };
}

module.exports = { createAdminGuard };
