"use strict";

const crypto = require("node:crypto");
const { appendAdminAuditEvent, appendAdminAuditEventInTransaction } = require("./audit-store");

/**
 * Run a privileged database mutation and its success audit event in one
 * PostgreSQL transaction. If the audit append fails, the mutation rolls back.
 * External side effects must use an outbox written in this same transaction.
 */
async function runAuditedAdminMutation(options = {}) {
  const {
    requirePermission, request, response, permission, pool,
    action, target, metadata = {}, operation
  } = options;
  if (typeof requirePermission !== "function" || typeof operation !== "function" ||
      !pool || typeof pool.connect !== "function") {
    throw new TypeError("An admin guard, PostgreSQL pool and operation are required.");
  }
  if (typeof action !== "string" || !action.trim() || action.length > 256 ||
      typeof target !== "string" || !target.trim() || target.length > 256) {
    throw new TypeError("Audited action and target are required.");
  }

  const principal = await requirePermission(request, response, permission);
  if (!principal) return null;

  const suppliedId = request?.headers?.["x-request-id"];
  const requestId = typeof suppliedId === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(suppliedId)
    ? suppliedId : crypto.randomUUID();
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const outcome = await operation(client, principal);
    const value = outcome && typeof outcome === "object" && Object.hasOwn(outcome, "value")
      ? outcome.value : outcome;
    const auditMetadata = outcome && typeof outcome === "object" && Object.hasOwn(outcome, "auditMetadata")
      ? outcome.auditMetadata : metadata;
    const audit = await appendAdminAuditEventInTransaction(client, {
      actorSubject: principal.subject,
      action,
      target,
      outcome: "success",
      requestId,
      metadata: auditMetadata
    });
    await client.query("COMMIT");
    transactionOpen = false;
    return Object.freeze({ principal, value, audit, requestId });
  } catch (error) {
    if (transactionOpen) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      transactionOpen = false;
    }
    const failureCode = typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(error.code)
      ? error.code : "operation_failed";
    try {
      await appendAdminAuditEvent(client, {
        actorSubject: principal.subject,
        action,
        target,
        outcome: "failed",
        requestId,
        metadata: { failureCode }
      });
    } catch { /* never hide the original operation/audit failure */ }
    throw error;
  } finally {
    if (typeof client.release === "function") client.release();
  }
}

module.exports = { runAuditedAdminMutation };
