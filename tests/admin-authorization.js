"use strict";

const assert = require("node:assert/strict");
const { authorizeAdmin, PERMISSIONS, ROLE_PERMISSIONS } = require("../lib/admin/authorization");

const principal = (patch = {}) => ({
  verified: true,
  subject: "admin-user-1",
  status: "active",
  roles: ["security_admin"],
  mfaVerified: false,
  ...patch
});
let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

try {
  test("denies missing, unverified and malformed principals", () => {
    assert.equal(authorizeAdmin(null, "platform:read").reason, "authentication_required");
    assert.equal(authorizeAdmin(principal({ verified: false }), "platform:read").allowed, false);
    assert.equal(authorizeAdmin(principal({ subject: "" }), "platform:read").reason, "invalid_principal");
  });

  test("denies suspended accounts and unknown roles", () => {
    assert.equal(authorizeAdmin(principal({ status: "suspended" }), "risk:read").reason, "account_not_active");
    assert.equal(authorizeAdmin(principal({ roles: ["security_admin", "owner"] }), "risk:read").reason, "unknown_role");
  });

  test("enforces least privilege and MFA across admin roles", () => {
    assert.equal(authorizeAdmin(principal(), "risk:read").reason, "mfa_required");
    assert.equal(authorizeAdmin(principal({ mfaVerified: true }), "risk:read").allowed, true);
    assert.equal(authorizeAdmin(principal(), "billing:read").allowed, false);
    assert.equal(authorizeAdmin(principal({ roles: ["support_admin"] }), "users:support").reason, "mfa_required");
    assert.equal(authorizeAdmin(principal({ roles: ["support_admin"], mfaVerified: true }), "users:support").allowed, true);
    assert.equal(authorizeAdmin(principal({ roles: ["support_admin"] }), "access:manage").allowed, false);
    assert.equal(authorizeAdmin(principal({ roles: ["read_only_auditor"] }), "revenue:read").reason, "mfa_required");
    assert.equal(authorizeAdmin(principal({ roles: ["read_only_auditor"], mfaVerified: true }), "revenue:read").allowed, true);
    assert.equal(authorizeAdmin(principal({ roles: ["read_only_auditor"] }), "billing:manage").allowed, false);
  });

  test("requires MFA for all protected administrative permissions", () => {
    assert.equal(authorizeAdmin(principal(), "risk:manage").reason, "mfa_required");
    assert.equal(authorizeAdmin(principal({ mfaVerified: true }), "risk:manage").allowed, true);
    assert.equal(authorizeAdmin(principal({ roles: ["super_admin"] }), "access:manage").reason, "mfa_required");
    assert.equal(authorizeAdmin(principal({ roles: ["super_admin"], mfaVerified: true }), "access:manage").allowed, true);
  });

  test("does not grant unknown permissions or trust wildcard roles", () => {
    assert.equal(authorizeAdmin(principal(), "*").reason, "unknown_permission");
    assert.equal(authorizeAdmin(principal({ roles: ["*"] }), "platform:read").reason, "unknown_role");
  });

  test("role permission grants are deeply immutable", () => {
    for (const grants of Object.values(ROLE_PERMISSIONS)) {
      assert.equal(Object.isFrozen(grants), true);
    }
    assert.throws(() => ROLE_PERMISSIONS.security_admin.push("billing:manage"), TypeError);
  });

  test("exhaustively enforces every registered role-permission pair", () => {
    for (const [role, grants] of Object.entries(ROLE_PERMISSIONS)) {
      for (const permission of PERMISSIONS) {
        const expected = grants.includes(permission);
        const withoutMfa = authorizeAdmin(principal({ roles: [role], mfaVerified: false }), permission);
        if (!expected) {
          assert.equal(withoutMfa.allowed, false, role + " must not receive " + permission);
        } else {
          assert.equal(withoutMfa.reason, "mfa_required", role + " must satisfy MFA for " + permission);
          assert.equal(authorizeAdmin(principal({ roles: [role], mfaVerified: true }), permission).allowed, true);
        }
      }
    }
  });

  process.stdout.write("\\n" + passed + " admin authorization tests passed.\\n");
} catch (error) {
  process.stderr.write(error.stack + "\\n");
  process.exitCode = 1;
}
