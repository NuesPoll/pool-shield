"use strict";

const assert = require("node:assert/strict");
const { checkSharedRateLimit, configuration } = require("../lib/security/shared-rate-limit");

(async () => {
  assert.equal(configuration({}), null);
  assert.throws(() => configuration({ UPSTASH_REDIS_REST_URL: "https://redis.example" }), /incomplete/);
  assert.throws(() => configuration({ UPSTASH_REDIS_REST_URL: "http://redis.example", UPSTASH_REDIS_REST_TOKEN: "x" }), /HTTPS/);
  assert.equal(await checkSharedRateLimit({
    namespace: "scan", identifier: "127.0.0.1", limit: 120, windowMs: 60000, env: {}
  }), null);

  let request;
  const env = { UPSTASH_REDIS_REST_URL: "https://redis.example", UPSTASH_REDIS_REST_TOKEN: "server-secret" };
  const blocked = await checkSharedRateLimit({
    namespace: "bin-window", identifier: "203.0.113.10", limit: 20, windowMs: 60000, env,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ result: 21 }) };
    }
  });
  assert.equal(blocked, true);
  assert.equal(request.url, new URL(env.UPSTASH_REDIS_REST_URL).toString());
  assert.equal(request.options.headers.Authorization, "Bearer server-secret");
  assert.equal(request.options.redirect, "error");
  const command = JSON.parse(request.options.body);
  assert.equal(command[0], "EVAL");
  assert.equal(command[2], 1);
  assert.equal(command[4], 60000);
  assert.match(command[3], /^pool-shield:rate:bin-window:[a-f0-9]{64}$/);
  assert.ok(!command[3].includes("203.0.113.10"));

  assert.equal(await checkSharedRateLimit({
    namespace: "scan", identifier: "ip", limit: 120, windowMs: 60000, env,
    fetchImpl: async () => ({ ok: true, json: async () => ({ result: 120 }) })
  }), false);
  await assert.rejects(() => checkSharedRateLimit({
    namespace: "scan", identifier: "ip", limit: 120, windowMs: 60000, env,
    fetchImpl: async () => ({ ok: false, status: 503 })
  }), /unavailable/);
  await assert.rejects(() => checkSharedRateLimit({
    namespace: "scan", identifier: "ip", limit: 120, windowMs: 60000, env,
    fetchImpl: async () => ({ ok: true, json: async () => ({ result: "not-a-number" }) })
  }), /invalid counter/);
  await assert.rejects(() => checkSharedRateLimit({
    namespace: "bad namespace", identifier: "ip", limit: 120, windowMs: 60000, env
  }), /parameters are invalid/);
  console.log("Shared rate-limit checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
