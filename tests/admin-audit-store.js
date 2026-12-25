"use strict";

const assert = require("node:assert/strict");
const { appendAdminAuditEvent, verifyAdminAuditChain, normalizeInput } = require("../lib/admin/audit-store");

class FakePg {
  constructor() { this.rows = []; this.commands = []; this.clock = new Date("2026-12-25T10:00:00.000Z"); }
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
      const [event_number,id,occurred_at,actor_subject,action,target,outcome,request_id,source_ip_hash,metadata,previous_hash,event_hash] = params;
      this.rows.push({ event_number,id,occurred_at,actor_subject,action,target,outcome,request_id,source_ip_hash,metadata:JSON.parse(metadata),previous_hash,event_hash });
      this.clock = new Date(this.clock.getTime() + 1000);
      return { rows: [] };
    }
    if (sql.includes("FROM public.admin_audit_events ORDER BY event_number ASC")) return { rows: this.rows };
    throw new Error("Unexpected SQL: " + sql);
  }
}

(async () => {
  const craftedMetadata = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"safe":true}}');
  const normalized = normalizeInput({
    actorSubject: "admin-1", action: "audit:test", target: "metadata:test",
    outcome: "success", requestId: "req-prototype", metadata: craftedMetadata
  });
  assert.equal(Object.prototype.hasOwnProperty.call(normalized.metadata, "__proto__"), true);
  assert.equal(normalized.metadata.__proto__.polluted, true);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized.metadata, "constructor"), true);

  const db = new FakePg();
  const first = await appendAdminAuditEvent(db, {
    actorSubject: "admin-1", action: "risk:manage", target: "pool:abc",
    outcome: "success", requestId: "req-1", metadata: { changed: "threshold", before: 4, after: 5 }
  });
  const second = await appendAdminAuditEvent(db, {
    actorSubject: "admin-2", action: "users:support", target: "user:xyz",
    outcome: "denied", requestId: "req-2", sourceIpHash: "a".repeat(64), metadata: { reason: "mfa_required" }
  });
  assert.equal(first.eventNumber, "1");
  assert.equal(second.eventNumber, "2");
  assert.notEqual(first.eventHash, second.eventHash);
  assert.ok(db.commands.includes("SELECT pg_advisory_xact_lock($1)"));
  assert.deepEqual(await verifyAdminAuditChain(db), { valid: true, checked: 2, headHash: second.eventHash });

  db.rows[0].metadata.after = 99;
  const broken = await verifyAdminAuditChain(db);
  assert.equal(broken.valid, false);
  assert.equal(broken.failedAt, "1");
  assert.equal(broken.reason, "event_hash_mismatch");

  await assert.rejects(() => appendAdminAuditEvent(db, {
    actorSubject: "admin-1", action: "billing:manage", target: "invoice:1",
    outcome: "success", requestId: "req-3", metadata: { api_key: "do-not-log" }
  }), /Sensitive values/);
  console.log("Admin audit persistence checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
