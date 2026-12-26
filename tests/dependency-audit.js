"use strict";

const assert = require("node:assert/strict");
const { evaluateAudit, isDocumentedException } = require("../scripts/audit-dependencies");

const advisory = {
  name: "bigint-buffer",
  severity: "high",
  via: [{ url: "https://github.com/advisories/GHSA-3gc7-fjrx-p6mg" }]
};

const transitive = {
  name: "@solana/buffer-layout-utils",
  severity: "high",
  via: ["bigint-buffer"]
};

assert.equal(isDocumentedException(advisory), true);
assert.equal(isDocumentedException(transitive), true);
assert.equal(isDocumentedException({ ...advisory, severity: "critical" }), false);
assert.equal(isDocumentedException({ ...advisory, via: [{ url: "https://example.invalid/advisory" }] }), false);

const onlyApproved = evaluateAudit(1, { vulnerabilities: { "bigint-buffer": advisory } });
assert.equal(onlyApproved.failed, false);
assert.equal(onlyApproved.accepted.length, 1);

const unexpected = evaluateAudit(1, {
  vulnerabilities: {
    "bigint-buffer": advisory,
    "new-package": { name: "new-package", severity: "high", via: ["other"] }
  }
});
assert.equal(unexpected.failed, true);
assert.equal(unexpected.unexpected.length, 1);

const registryFailureWithCachedAdvisory = evaluateAudit(2, {
  vulnerabilities: { "bigint-buffer": advisory }
});
assert.equal(registryFailureWithCachedAdvisory.failed, true);
assert.equal(registryFailureWithCachedAdvisory.operationalFailure, true);

const clean = evaluateAudit(0, { vulnerabilities: {} });
assert.equal(clean.failed, false);

process.stdout.write("Dependency audit policy tests passed.\\n");
