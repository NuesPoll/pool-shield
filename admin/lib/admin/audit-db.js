"use strict";

const { Pool } = require("pg");

const EXPECTED_USER = "pool_shield_audit_writer.chmcffyffulijnsgcnzd";
const POOLER_HOST_SUFFIX = ".pooler.supabase.com";
let singleton = null;

function parseAuditDatabaseUrl(value) {
  if (typeof value !== "string" || !value) throw new Error("Audit database is not configured.");
  let url;
  try { url = new URL(value); } catch { throw new Error("Audit database configuration is invalid."); }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("Audit database must use PostgreSQL.");
  }
  const hostname = url.hostname.toLowerCase();
  if (!hostname.endsWith(POOLER_HOST_SUFFIX) || url.username !== EXPECTED_USER ||
      !url.password || url.pathname !== "/postgres") {
    throw new Error("Audit database must use the restricted Pool Shield Supabase session-pooler role.");
  }
  if (url.search || url.hash) throw new Error("Audit database URL must not contain query parameters or fragments.");
  const port = Number(url.port || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Audit database port is invalid.");
  return Object.freeze({
    host: hostname,
    port,
    database: "postgres",
    user: EXPECTED_USER,
    password: decodeURIComponent(url.password)
  });
}

function createAuditPool(options = {}) {
  const connection = parseAuditDatabaseUrl(options.connectionString || process.env.ADMIN_DATABASE_URL);
  return new Pool({
    ...connection,
    ssl: { rejectUnauthorized: true },
    application_name: "pool-shield-admin-audit",
    max: 2,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    maxUses: 7500,
    allowExitOnIdle: true
  });
}

function getAuditPool(env = process.env) {
  if (!env.ADMIN_DATABASE_URL) throw new Error("Audit database is not configured.");
  if (!singleton) singleton = createAuditPool({ connectionString: env.ADMIN_DATABASE_URL });
  return singleton;
}

async function closeAuditPool() {
  if (!singleton) return;
  const pool = singleton;
  singleton = null;
  await pool.end();
}

module.exports = { parseAuditDatabaseUrl, createAuditPool, getAuditPool, closeAuditPool };
