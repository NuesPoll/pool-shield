"use strict";

const assert = require("node:assert/strict");
const { runAuditedAdminMutation } = require("../lib/admin/audited-mutation");
const { verifyAdminAuditChain } = require("../lib/admin/audit-store");

class FakePg {
  constructor() {
    this.rows = [];
    this.commands = [];
    this.clock = new Date("2026-12-25T12:00:00.000Z");
    this.failInsertCount = 0;
  }
  async query(sql, params = []) {
    this.commands.push(sql.trim().split(/\s+/).slice(0, 3).join(" "));
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (sql.includes("SELECT event_number, event_hash")) {
      const row = this.rows[this.rows.length - 1];
      return { rows: row ? [{ event_number: row.event_number, event_hash: row.event_hash }] : [] };
    }
    if (sql.includes("SELECT clock_timestamp")) return { rows: [{ occurred_at: this.clock }] };
    if (sql.includes("INSERT INTO public.admin_audit_events")) {
      if (this.failInsertCount > 0) { this.failInsertCount--; throw new Error("simulated audit storage failure"); }
      const [event_number,id,occurred_at,actor_subject,action,target,outcome,request_id,source_ip_hash,metadata,previous_hash,event_hash] = params;
      this.rows.push({ event_number,id,occurred_at,actor_subject,action,target,outcome,request_id,source_ip_hash,metadata:JSON.parse(metadata),previous_hash,event_hash });
      this.clock = new Date(this.clock.getTime() + 1000);
      return { rows: [] };
    }
    if (sql.includes("FROM public.admin_audit_events ORDER BY event_number ASC")) return { rows: this.rows };
    throw new Error("Unexpected SQL: " + sql);
  }
  release() { this.released = true; }
}
function poolFor(db) { return { connect: async () => db }; }

(async () => {
  const principal = { verified: true, subject: "admin-1", status: "active", roles: ["super_admin"], mfaVerified: true };
  const guard = async () => principal;
  const db = new FakePg();
  const result = await runAuditedAdminMutation({
    requirePermission: guard,
    request: { headers: { "x-request-id": "request-123" } },
    response: {},
    permission: "billing:manage",
    pool: poolFor(db),
    action: "billing:manage",
    target: "plan:pro",
    operation: async (client, actor) => {
      assert.equal(client, db);
      assert.equal(actor.subject, principal.subject);
      return { value: { updated: true }, auditMetadata: { changed: "price" } };
    }
  });
  assert.deepEqual(result.value, { updated: true });
  assert.equal(result.requestId, "request-123");
  assert.equal(db.rows[0].outcome, "success");
  assert.equal(db.rows[0].metadata.changed, "price");
  assert.ok(db.commands.includes("COMMIT"));
  assert.equal(db.released, true);
  assert.equal((await verifyAdminAuditChain(db)).valid, true);

  const deniedDb = new FakePg();
  const denied = await runAuditedAdminMutation({
    requirePermission: async () => null,
    request: { headers: {} }, response: {}, permission: "billing:manage",
    pool: poolFor(deniedDb), action: "billing:manage", target: "plan:pro",
    operation: async () => { throw new Error("must not run"); }
  });
  assert.equal(denied, null);
  assert.equal(deniedDb.commands.length, 0);

  const failedDb = new FakePg();
  await assert.rejects(() => runAuditedAdminMutation({
    requirePermission: guard, request: { headers: {} }, response: {},
    permission: "billing:manage", pool: poolFor(failedDb),
    action: "billing:manage", target: "plan:pro",
    operation: async () => { throw Object.assign(new Error("private failure detail"), { code: "RULE_REJECTED" }); }
  }), /private failure detail/);
  assert.ok(failedDb.commands.includes("ROLLBACK"));
  assert.equal(failedDb.rows[0].outcome, "failed");
  assert.deepEqual(failedDb.rows[0].metadata, { failureCode: "RULE_REJECTED" });
  assert.equal((await verifyAdminAuditChain(failedDb)).valid, true);

  const auditFailureDb = new FakePg();
  auditFailureDb.failInsertCount = 1;
  await assert.rejects(() => runAuditedAdminMutation({
    requirePermission: guard, request: { headers: {} }, response: {},
    permission: "billing:manage", pool: poolFor(auditFailureDb),
    action: "billing:manage", target: "plan:pro",
    operation: async () => ({ value: "mutation result" })
  }), /simulated audit storage failure/);
  assert.ok(auditFailureDb.commands.includes("ROLLBACK"));
  assert.ok(auditFailureDb.commands.indexOf("ROLLBACK") < auditFailureDb.commands.lastIndexOf("COMMIT"));
  assert.equal(auditFailureDb.rows[0].outcome, "failed");
  console.log("Audited admin mutation checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
