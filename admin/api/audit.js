"use strict";

const crypto = require("node:crypto");
const { createOidcVerifier } = require("../lib/admin/oidc");
const { createAdminGuard } = require("../lib/admin/route-guard");
const { getAuditPool } = require("../lib/admin/audit-db");
const { appendAdminAuditEvent } = require("../lib/admin/audit-store");
const { checkSharedRateLimit } = require("../../lib/security/shared-rate-limit");
const AUDIT_READ_LIMIT = 30;
const AUDIT_READ_WINDOW_MS = 60000;

function parseQuery(req) {
  const url = new URL(req.url || "/api/audit", "https://admin.pool-shield.invalid");
  const allowed = new Set(["limit", "before"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
      throw new TypeError("Invalid audit query.");
    }
  }
  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new TypeError("Invalid limit.");
  const before = url.searchParams.get("before");
  if (before !== null && (!/^[1-9][0-9]{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
    throw new TypeError("Invalid cursor.");
  }
  return { limit, before };
}

function createAuditHandler(options = {}) {
  const env = options.env || process.env;
  let requirePermission = options.requirePermission || null;
  if (!requirePermission) {
    try {
      const verifier = options.verifier || createOidcVerifier({
        issuer: env.ADMIN_OIDC_ISSUER,
        audience: env.ADMIN_OIDC_AUDIENCE,
        jwksUrl: env.ADMIN_OIDC_JWKS_URL,
        roleClaim: env.ADMIN_OIDC_ROLE_CLAIM,
        accountStatusClaim: env.ADMIN_OIDC_ACCOUNT_STATUS_CLAIM,
        accountActiveValue: env.ADMIN_OIDC_ACTIVE_VALUE,
        mfaClaim: env.ADMIN_OIDC_MFA_CLAIM,
        mfaValue: env.ADMIN_OIDC_MFA_VALUE,
        maxTokenAgeSec: env.ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS ? Number(env.ADMIN_OIDC_MAX_TOKEN_AGE_SECONDS) : undefined
      });
      requirePermission = createAdminGuard(verifier);
    } catch {
      requirePermission = null;
    }
  }

  return async function adminAuditHandler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Authorization");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (!requirePermission) {
      return res.status(503).json({ error: "Admin identity provider is not configured." });
    }
    const principal = await requirePermission(req, res, "audit:read");
    if (!principal) return;
    let query;
    try { query = parseQuery(req); }
    catch { return res.status(400).json({ error: "Invalid audit query." }); }

    let rateLimited;
    try {
      rateLimited = await (options.checkSharedRateLimit || checkSharedRateLimit)({
        env,
        namespace: "admin-audit-read",
        identifier: principal.subject,
        limit: AUDIT_READ_LIMIT,
        windowMs: AUDIT_READ_WINDOW_MS
      });
    } catch {
      return res.status(503).json({ error: "Admin request protection is temporarily unavailable." });
    }
    if (rateLimited === true) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many audit requests. Wait a minute and try again." });
    }
    if (rateLimited !== false) {
      return res.status(503).json({ error: "Admin request protection is not configured." });
    }

    let pool;
    try { pool = options.pool || getAuditPool(env); }
    catch { return res.status(503).json({ error: "Audit storage is not configured." }); }

    let client;
    try {
      const sql = query.before
        ? `SELECT event_number, id, occurred_at, actor_subject, action, target, outcome,
                  request_id, metadata, previous_hash, event_hash
             FROM public.admin_audit_events
            WHERE event_number < $1
            ORDER BY event_number DESC LIMIT $2`
        : `SELECT event_number, id, occurred_at, actor_subject, action, target, outcome,
                  request_id, metadata, previous_hash, event_hash
             FROM public.admin_audit_events
            ORDER BY event_number DESC LIMIT $1`;
      const params = query.before ? [query.before, query.limit] : [query.limit];
      const result = await pool.query(sql, params);
      // Never trust a caller-supplied correlation ID as an audit identity.
      const requestId = crypto.randomUUID();
      client = await pool.connect();
      await appendAdminAuditEvent(client, {
        actorSubject: principal.subject,
        action: "audit:read",
        target: "admin_audit_events",
        outcome: "success",
        requestId,
        metadata: { limit: query.limit, before: query.before }
      });
      return res.status(200).json({
        events: result.rows.map(row => ({
          eventNumber: String(row.event_number),
          id: row.id,
          occurredAt: new Date(row.occurred_at).toISOString(),
          actorSubject: row.actor_subject,
          action: row.action,
          target: row.target,
          outcome: row.outcome,
          requestId: row.request_id,
          metadata: row.metadata,
          previousHash: row.previous_hash,
          eventHash: row.event_hash
        })),
        nextBefore: result.rows.length ? String(result.rows[result.rows.length - 1].event_number) : null
      });
    } catch {
      return res.status(503).json({ error: "Audit storage is temporarily unavailable." });
    } finally {
      if (client && typeof client.release === "function") client.release();
    }
  };
}

const handler = createAuditHandler();
handler.createAuditHandler = createAuditHandler;
handler.parseQuery = parseQuery;
module.exports = handler;
