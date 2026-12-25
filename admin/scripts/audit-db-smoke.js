"use strict";

const assert = require("node:assert/strict");
const { getAuditPool, closeAuditPool } = require("../lib/admin/audit-db");
const { appendAdminAuditEvent, verifyAdminAuditChain } = require("../lib/admin/audit-store");

async function main() {
  if (!process.env.ADMIN_DATABASE_URL) {
    throw new Error("ADMIN_DATABASE_URL is required; configure it only in the admin Preview environment.");
  }
  const pool = getAuditPool();
  let client;
  try {
    client = await pool.connect();
    const identity = await client.query(
      "SELECT current_user AS role, current_database() AS database"
    );
    assert.equal(identity.rows[0].role, "pool_shield_audit_writer.chmcffyffulijnsgcnzd");
    assert.equal(identity.rows[0].database, "postgres");

    const privileges = await client.query(`
      SELECT
        has_table_privilege(current_user, 'public.admin_audit_events', 'SELECT') AS can_select,
        has_table_privilege(current_user, 'public.admin_audit_events', 'INSERT') AS can_insert,
        has_table_privilege(current_user, 'public.admin_audit_events', 'UPDATE') AS can_update,
        has_table_privilege(current_user, 'public.admin_audit_events', 'DELETE') AS can_delete,
        has_table_privilege(current_user, 'public.admin_audit_events', 'TRUNCATE') AS can_truncate,
        rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
      FROM pg_roles WHERE rolname = current_user
    `);
    const p = privileges.rows[0];
    assert.equal(p.can_select, true);
    assert.equal(p.can_insert, true);
    for (const key of ["can_update", "can_delete", "can_truncate", "rolsuper", "rolcreatedb",
      "rolcreaterole", "rolreplication", "rolbypassrls"]) assert.equal(p[key], false, key);

    const before = await verifyAdminAuditChain(client);
    assert.equal(before.valid, true, "existing audit chain must verify before smoke test");

    const event = await appendAdminAuditEvent(client, {
      actorSubject: "pool-shield-preview-smoke-test",
      action: "system:database_smoke_test",
      target: "admin_audit_events",
      outcome: "success",
      requestId: require("node:crypto").randomUUID(),
      metadata: { environment: "preview", check: "restricted_role_append_and_chain_verification" }
    });
    const after = await verifyAdminAuditChain(client);
    assert.equal(after.valid, true, "audit chain must verify after smoke test");
    assert.equal(after.checked, before.checked + 1);
    console.log(JSON.stringify({
      ok: true,
      role: identity.rows[0].role,
      privileges: { select: p.can_select, insert: p.can_insert, update: p.can_update, delete: p.can_delete, truncate: p.can_truncate },
      eventNumber: event.eventNumber,
      chainEventsVerified: after.checked,
      chainHeadHash: after.headHash
    }, null, 2));
  } finally {
    if (client) client.release();
    await closeAuditPool();
  }
}

main().catch(error => {
  console.error("Admin audit database smoke test failed:", error.message);
  process.exitCode = 1;
});
