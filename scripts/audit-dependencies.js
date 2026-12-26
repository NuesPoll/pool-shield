"use strict";

const { spawnSync } = require("node:child_process");

const allowedDependencyChain = new Map([
  ["bigint-buffer", ["https://github.com/advisories/GHSA-3gc7-fjrx-p6mg"]],
  ["@solana/buffer-layout-utils", ["bigint-buffer"]],
  ["@solana/spl-token", ["@solana/buffer-layout-utils"]],
  ["@meteora-ag/dlmm", ["@solana/spl-token"]]
]);

function isDocumentedException(vulnerability) {
  const allowedVia = allowedDependencyChain.get(vulnerability && vulnerability.name);
  const via = vulnerability && Array.isArray(vulnerability.via) ? vulnerability.via : [];
  if (!allowedVia || vulnerability.severity !== "high" || via.length === 0) return false;

  const identifiers = via.map(item =>
    typeof item === "string" ? item : item && typeof item.url === "string" ? item.url : null
  );
  return identifiers.every(identifier => allowedVia.includes(identifier));
}

function evaluateAudit(status, report) {
  const vulnerabilities = Object.values((report && report.vulnerabilities) || {});
  const accepted = vulnerabilities.filter(isDocumentedException);
  const unexpected = vulnerabilities.filter(item => !isDocumentedException(item));
  const operationalFailure = status !== 0 && status !== 1;
  const failed = operationalFailure || unexpected.length > 0 || (status === 1 && accepted.length === 0);
  return { failed, accepted, unexpected, operationalFailure };
}

function run() {
  const prefix = process.argv[2];
  const args = ["audit", "--omit=dev", "--json"];
  if (prefix) args.push("--prefix", prefix);

  const result = spawnSync("npm", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error) {
    process.stderr.write("Dependency audit could not start: " + result.error.message + "\\n");
    process.exitCode = 2;
    return;
  }

  let report;
  try {
    report = JSON.parse(result.stdout || "");
  } catch {
    process.stderr.write("Dependency audit returned invalid JSON.\\n");
    if (result.stderr) process.stderr.write(result.stderr);
    process.exitCode = 2;
    return;
  }

  const evaluation = evaluateAudit(result.status, report);
  for (const vulnerability of evaluation.accepted) {
    process.stdout.write(
      "ACCEPTED, TRACKED UPSTREAM ADVISORY: " + vulnerability.name +
      " (" + vulnerability.severity + ") — documented Solana dependency chain\\n"
    );
  }

  if (evaluation.failed) {
    process.stderr.write("Unapproved production dependency vulnerabilities or audit errors were found:\\n");
    for (const vulnerability of evaluation.unexpected) {
      process.stderr.write(
        "- " + vulnerability.name + " (" + vulnerability.severity + "): " +
        (vulnerability.via || []).map(item => typeof item === "object" ? item.title : item).join("; ") + "\\n"
      );
    }
    if (evaluation.operationalFailure) process.stderr.write("npm audit exited with status " + result.status + ".\\n");
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    "Production dependency audit passed. " +
    evaluation.accepted.length + " explicitly documented upstream exception(s).\\n"
  );
}

if (require.main === module) run();

module.exports = { isDocumentedException, evaluateAudit };
