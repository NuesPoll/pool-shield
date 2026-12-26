"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseAuditDatabaseUrl } = require("../lib/admin/audit-db");

const user = "pool_shield_audit_writer.chmcffyffulijnsgcnzd";
const host = "aws-0-us-east-1.pooler.supabase.com";

test("audit database URL accepts only the dedicated Supabase pooler role", () => {
  const parsed = parseAuditDatabaseUrl(`postgresql://${user}:p%40ss%3Aword@${host}:5432/postgres`);
  assert.equal(parsed.user, user);
  assert.equal(parsed.host, host);
  assert.equal(parsed.password, "p@ss:word");
  assert.equal(parsed.database, "postgres");
});

test("audit database URL rejects broad roles, direct hosts, plaintext and query overrides", () => {
  const invalid = [
    `postgresql://postgres.chmcffyffulijnsgcnzd:secret@${host}:5432/postgres`,
    `postgresql://${user}:secret@db.chmcffyffulijnsgcnzd.supabase.co:5432/postgres`,
    `http://${user}:secret@${host}:5432/postgres`,
    `postgresql://${user}@${host}:5432/postgres`,
    `postgresql://${user}:secret@${host}:5432/postgres?sslmode=disable`
  ];
  for (const value of invalid) assert.throws(() => parseAuditDatabaseUrl(value));
});
