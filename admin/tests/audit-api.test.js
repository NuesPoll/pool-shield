"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAuditHandler, parseQuery } = require("../api/audit");

class FakeClient {
  constructor() { this.commands = []; this.insertParams = null; this.released = false; }
  async query(sql, params) {
    this.commands.push(sql);
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (sql.includes("SELECT event_number, event_hash")) return { rows: [] };
    if (sql.includes("clock_timestamp")) return { rows: [{ occurred_at: new Date("2026-12-25T12:00:00.000Z") }] };
    if (sql.includes("INSERT INTO public.admin_audit_events")) { this.insertParams = params; return { rows: [] }; }
    throw new Error("Unexpected SQL: " + sql);
  }
  release() { this.released = true; }
}

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("audit query accepts bounded pagination only", () => {
  assert.deepEqual(parseQuery({ url: "/api/audit?limit=25&before=100" }), { limit: 25, before: "100" });
  assert.deepEqual(parseQuery({ url: "/api/audit" }), { limit: 50, before: null });
  for (const url of ["/api/audit?limit=0", "/api/audit?limit=101", "/api/audit?limit=1.5",
    "/api/audit?before=-1", "/api/audit?before=99999999999999999999",
    "/api/audit?limit=10&limit=20", "/api/audit?unknown=1"]) {
    assert.throws(() => parseQuery({ url }));
  }
});

test("audit API requires audit:read and writes a server-authenticated read event", async () => {
  const client = new FakeClient();
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [{
        event_number: "8", id: "event-8", occurred_at: new Date("2026-12-25T11:00:00.000Z"),
        actor_subject: "admin-2", action: "risk:manage", target: "pool:abc",
        outcome: "success", request_id: "request-8", metadata: { changed: "threshold" },
        previous_hash: "a".repeat(64), event_hash: "b".repeat(64)
      }] };
    },
    async connect() { return client; }
  };
  const calls = [];
  const handler = createAuditHandler({
    pool,
    checkSharedRateLimit: async () => false,
    requirePermission: async (_req, _res, permission) => {
      calls.push(permission);
      return { subject: "verified-admin" };
    }
  });
  const res = response();
  await handler({ method: "GET", url: "/api/audit?limit=10", headers: { "x-request-id": "caller-controlled-id" } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls, ["audit:read"]);
  assert.equal(res.body.events[0].eventNumber, "8");
  assert.equal(res.body.nextBefore, "8");
  assert.match(queries[0].sql, /FROM public\.admin_audit_events/);
  assert.deepEqual(queries[0].params, [10]);
  assert.ok(client.commands.some(sql => sql.includes("INSERT INTO public.admin_audit_events")));
  assert.match(client.insertParams[7], /^[0-9a-f-]{36}$/i);
  assert.notEqual(client.insertParams[7], "caller-controlled-id");
  assert.ok(client.commands.includes("COMMIT"));
  assert.equal(client.released, true);
  assert.equal(res.headers["Cache-Control"], "no-store");
});

test("audit API does not touch storage when permission is denied", async () => {
  let touched = false;
  const handler = createAuditHandler({
    pool: { query: async () => { touched = true; }, connect: async () => { touched = true; } },
    checkSharedRateLimit: async () => false,
    requirePermission: async (_req, res) => { res.status(403).json({ error: "Permission denied." }); return null; }
  });
  const res = response();
  await handler({ method: "GET", url: "/api/audit", headers: {} }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(touched, false);
});

test("audit API rejects writes and malformed pagination", async () => {
  const handler = createAuditHandler({
    pool: { query: async () => { throw new Error("must not query"); } },
    checkSharedRateLimit: async () => false,
    requirePermission: async () => ({ subject: "verified-admin" })
  });
  const post = response();
  await handler({ method: "POST", url: "/api/audit", headers: {} }, post);
  assert.equal(post.statusCode, 405);
  assert.equal(post.headers.Allow, "GET");
  const bad = response();
  await handler({ method: "GET", url: "/api/audit?limit=1000", headers: {} }, bad);
  assert.equal(bad.statusCode, 400);
});


test("audit API applies a shared per-admin quota before database access", async () => {
  let touched = false;
  let limitOptions;
  const handler = createAuditHandler({
    checkSharedRateLimit: async options => { limitOptions = options; return true; },
    pool: { query: async () => { touched = true; }, connect: async () => { touched = true; } },
    requirePermission: async () => ({ subject: "verified-admin" })
  });
  const res = response();
  await handler({ method: "GET", url: "/api/audit", headers: {} }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["Retry-After"], "60");
  assert.equal(touched, false);
  assert.equal(limitOptions.namespace, "admin-audit-read");
  assert.equal(limitOptions.identifier, "verified-admin");
  assert.equal(limitOptions.limit, 30);
  assert.equal(limitOptions.windowMs, 60000);
});

test("audit API fails closed when shared rate limiting is missing or unavailable", async () => {
  for (const checkSharedRateLimit of [async () => null, async () => { throw new Error("unavailable"); }]) {
    let touched = false;
    const handler = createAuditHandler({
      checkSharedRateLimit,
      pool: { query: async () => { touched = true; }, connect: async () => { touched = true; } },
      requirePermission: async () => ({ subject: "verified-admin" })
    });
    const res = response();
    await handler({ method: "GET", url: "/api/audit", headers: {} }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(touched, false);
  }
});
