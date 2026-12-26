"use strict";

const { spawnSync } = require("node:child_process");

const allowedDependencyChain = new Map([
  ["bigint-buffer", ["https://github.com/advisories/GHSA-3gc7-fjrx-p6mg"]],
  ["@solana/buffer-layout-utils", ["bigint-buffer"]],
  ["@solana/spl-token", ["@solana/buffer-layout-utils"]],
  ["@meteora-ag/dlmm", ["@solana/spl-token"]]
]);

const prefix = process.argv[2];
const args = ["audit", "--omit=dev", "--json"];
if (prefix) args.push("--prefix", prefix);

const result = spawnSync("npm", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
if (result.error) {
  process.stderr.write("Dependency audit could not start: " + result.error.message + "\n");
  process.exit(2);
}

let report;
try {
  report = JSON.parse(result.stdout || "");
} catch {
  process.stderr.write("Dependency audit returned invalid JSON.\n");
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(2);
}

const vulnerabilities = Object.values(report.vulnerabilities || {});
const unexpected = [];
const accepted = [];

for (const vulnerability of vulnerabilities) {
  const allowedVia = allowedDependencyChain.get(vulnerability.name);
  const via = Array.isArray(vulnerability.via) ? vulnerability.via : [];
  const viaIdentifiers = via.map(item =>
    typeof item === "string" ? item : item && typeof item.url === "string" ? item.url : null
  );
  const isExactDocumentedException = Boolean(
    allowedVia &&
    viaIdentifiers.length > 0 &&
    viaIdentifiers.every(identifier => allowedVia.includes(identifier))
  );

  if (isExactDocumentedException) {
    accepted.push(vulnerability);
  } else {
    unexpected.push(vulnerability);
  }
}

for (const vulnerability of accepted) {
  process.stdout.write(
    "ACCEPTED, TRACKED UPSTREAM ADVISORY: " + vulnerability.name +
    " (" + vulnerability.severity + ") — documented Solana dependency chain\n"
  );
}

if (unexpected.length > 0 || (result.status !== 0 && result.status !== 1) || (result.status === 1 && accepted.length === 0)) {
  process.stderr.write("Unapproved production dependency vulnerabilities were found:\n");
  for (const vulnerability of unexpected) {
    process.stderr.write(
      "- " + vulnerability.name + " (" + vulnerability.severity + "): " +
      (vulnerability.via || []).map(item => typeof item === "object" ? item.title : item).join("; ") + "\n"
    );
  }
  process.exit(1);
}

process.stdout.write(
  "Production dependency audit passed. " +
  vulnerabilities.length + " finding(s); " + accepted.length +
  " explicitly documented upstream exception(s).\n"
);
