"use strict";

const PERMISSIONS = Object.freeze([
  "platform:read",
  "pools:read",
  "risk:read",
  "risk:manage",
  "users:read",
  "users:support",
  "revenue:read",
  "billing:read",
  "billing:manage",
  "infrastructure:read",
  "protocols:manage",
  "audit:read",
  "access:manage"
]);

const ROLE_PERMISSIONS = Object.freeze({
  super_admin: PERMISSIONS,
  security_admin: Object.freeze(["platform:read", "pools:read", "risk:read", "risk:manage", "audit:read"]),
  operations_admin: Object.freeze(["platform:read", "pools:read", "infrastructure:read", "protocols:manage", "audit:read"]),
  support_admin: Object.freeze(["platform:read", "users:read", "users:support"]),
  read_only_auditor: Object.freeze(["platform:read", "pools:read", "risk:read", "users:read", "revenue:read", "billing:read", "infrastructure:read", "audit:read"])
});

// All protected admin access, including read-only routes, requires verified MFA.
const MFA_REQUIRED = new Set(PERMISSIONS);

/**
 * Authorization policy for use only after an authentication adapter has
 * cryptographically verified the identity and populated the principal.
 * Never construct this principal directly from browser headers or request JSON.
 */
function authorizeAdmin(principal, permission) {
  if (!principal || typeof principal !== "object" || principal.verified !== true) {
    return Object.freeze({ allowed: false, reason: "authentication_required" });
  }
  if (typeof principal.subject !== "string" || !principal.subject.trim()) {
    return Object.freeze({ allowed: false, reason: "invalid_principal" });
  }
  if (principal.status !== "active") {
    return Object.freeze({ allowed: false, reason: "account_not_active" });
  }
  if (!PERMISSIONS.includes(permission)) {
    return Object.freeze({ allowed: false, reason: "unknown_permission" });
  }
  if (!Array.isArray(principal.roles) || principal.roles.length === 0) {
    return Object.freeze({ allowed: false, reason: "role_required" });
  }

  const recognized = principal.roles.filter(role => Object.hasOwn(ROLE_PERMISSIONS, role));
  if (recognized.length !== principal.roles.length) {
    return Object.freeze({ allowed: false, reason: "unknown_role" });
  }
  const granted = new Set(recognized.flatMap(role => ROLE_PERMISSIONS[role]));
  if (!granted.has(permission)) {
    return Object.freeze({ allowed: false, reason: "permission_denied" });
  }
  if (MFA_REQUIRED.has(permission) && principal.mfaVerified !== true) {
    return Object.freeze({ allowed: false, reason: "mfa_required" });
  }
  return Object.freeze({ allowed: true, reason: "granted" });
}

module.exports = { PERMISSIONS, ROLE_PERMISSIONS, authorizeAdmin };
