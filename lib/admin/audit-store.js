"use strict";

const crypto = require("node:crypto");
const LOCK_KEY = 73190421;
const ZERO_HASH = "0".repeat(64);
const FORBIDDEN_KEY = /(?:token|secret|password|private.?key|authorization|api.?key|rpc.?url|cookie)/i;

function stableValue(value, depth = 0) {
  if (depth > 6) throw new TypeError("Audit metadata is too deeply nested.");
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Audit metadata contains a non-finite number.");
    return value;
  }
  if (typeof value === "string") {
    if (value.length > 2000) throw new TypeError("Audit metadata string is too long.");
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) throw new TypeError("Audit metadata array is too large.");
    return value.map(item => stableValue(item, depth + 1));
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("Audit metadata must contain only plain JSON values.");
  }
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (FORBIDDEN_KEY.test(key)) throw new TypeError("Sensitive values must not be written to the audit log.");
    Object.defineProperty(out, key, {
      value: stableValue(value[key], depth + 1),
      enumerable: true,
      writable: true,
      configurable: true
    });
  }
  return out;
}

function normalizeInput(input) {
  if (!input || typeof input !== "object") throw new TypeError("Audit event is required.");
  const fields = ["actorSubject", "action", "target", "outcome", "requestId"];
  const normalized = {};
  for (const field of fields) {
    const value = input[field];
    if (typeof value !== "string" || !value.trim() || value.length > 256) {
      throw new TypeError("Audit " + field + " is invalid.");
    }
    normalized[field] = value.trim();
  }
  normalized.sourceIpHash = input.sourceIpHash == null ? null : String(input.sourceIpHash);
  if (normalized.sourceIpHash !== null && !/^[a-f0-9]{64}$/i.test(normalized.sourceIpHash)) {
    throw new TypeError("Audit sourceIpHash must be a SHA-256 digest.");
  }
  normalized.metadata = stableValue(input.metadata || {});
  if (!normalized.metadata || Array.isArray(normalized.metadata) || typeof normalized.metadata !== "object") {
    throw new TypeError("Audit metadata must be a JSON object.");
  }
  const bytes = Buffer.byteLength(JSON.stringify(normalized.metadata), "utf8");
  if (bytes > 8192) throw new TypeError("Audit metadata exceeds the 8 KB limit.");
  return normalized;
}

function canonicalPayload(row) {
  const occurredAt = row.occurred_at instanceof Date ? row.occurred_at.toISOString() : new Date(row.occurred_at).toISOString();
  return {
    eventNumber: String(row.event_number),
    id: row.id,
    occurredAt,
    actorSubject: row.actor_subject,
    action: row.action,
    target: row.target,
    outcome: row.outcome,
    requestId: row.request_id,
    sourceIpHash: row.source_ip_hash || null,
    metadata: stableValue(row.metadata || {})
  };
}

function digest(previousHash, payload) {
  return crypto.createHash("sha256").update(previousHash + "\n" + JSON.stringify(payload)).digest("hex");
}

/**
 * Append an audit event inside the caller's PostgreSQL transaction.
 * The caller owns the client lifecycle. A transaction-scoped advisory lock
 * serializes event numbering and hash-chain construction across instances.
 */
async function appendAdminAuditEventInTransaction(client, input) {
  if (!client || typeof client.query !== "function") throw new TypeError("A PostgreSQL client is required.");
  const event = normalizeInput(input);
  await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
  const latest = await client.query(
    "SELECT event_number, event_hash FROM public.admin_audit_events ORDER BY event_number DESC LIMIT 1"
  );
  const eventNumber = latest.rows.length ? BigInt(latest.rows[0].event_number) + 1n : 1n;
  const previousHash = latest.rows.length ? latest.rows[0].event_hash : ZERO_HASH;
  const clock = await client.query("SELECT clock_timestamp() AS occurred_at");
  const id = crypto.randomUUID();
  const row = {
    event_number: eventNumber.toString(),
    id,
    occurred_at: clock.rows[0].occurred_at,
    actor_subject: event.actorSubject,
    action: event.action,
    target: event.target,
    outcome: event.outcome,
    request_id: event.requestId,
    source_ip_hash: event.sourceIpHash,
    metadata: event.metadata
  };
  const eventHash = digest(previousHash, canonicalPayload(row));
  await client.query(
    `INSERT INTO public.admin_audit_events
     (event_number, id, occurred_at, actor_subject, action, target, outcome,
      request_id, source_ip_hash, metadata, previous_hash, event_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)`,
    [eventNumber.toString(), id, row.occurred_at, event.actorSubject, event.action, event.target,
      event.outcome, event.requestId, event.sourceIpHash, JSON.stringify(event.metadata),
      previousHash, eventHash]
  );
  return Object.freeze({ eventNumber: eventNumber.toString(), id, occurredAt: new Date(row.occurred_at).toISOString(), eventHash });
}

/** Append an audit event in its own transaction. */
async function appendAdminAuditEvent(client, input) {
  if (!client || typeof client.query !== "function") throw new TypeError("A PostgreSQL client is required.");
  await client.query("BEGIN");
  try {
    const result = await appendAdminAuditEventInTransaction(client, input);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve the original failure */ }
    throw error;
  }
}

async function verifyAdminAuditChain(client) {
  if (!client || typeof client.query !== "function") throw new TypeError("A PostgreSQL client is required.");
  const result = await client.query(
    `SELECT event_number, id, occurred_at, actor_subject, action, target, outcome,
            request_id, source_ip_hash, metadata, previous_hash, event_hash
       FROM public.admin_audit_events ORDER BY event_number ASC`
  );
  let previousHash = ZERO_HASH;
  let expectedNumber = 1n;
  for (const row of result.rows) {
    if (BigInt(row.event_number) !== expectedNumber || row.previous_hash !== previousHash) {
      return Object.freeze({ valid: false, checked: Number(expectedNumber - 1n), failedAt: String(row.event_number), reason: "chain_link_mismatch" });
    }
    const calculated = digest(previousHash, canonicalPayload(row));
    if (calculated !== row.event_hash) {
      return Object.freeze({ valid: false, checked: Number(expectedNumber - 1n), failedAt: String(row.event_number), reason: "event_hash_mismatch" });
    }
    previousHash = row.event_hash;
    expectedNumber++;
  }
  return Object.freeze({ valid: true, checked: result.rows.length, headHash: previousHash });
}

module.exports = { appendAdminAuditEvent, appendAdminAuditEventInTransaction, verifyAdminAuditChain, normalizeInput, ZERO_HASH };
