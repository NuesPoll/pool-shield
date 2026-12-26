"use strict";

const assert = require("node:assert/strict");
const { createRpcClient } = require("../lib/solana/rpc-client");

const ok = (id, result) => ({ ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id, result }) });
let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

(async () => {
  try {
    await test("requires HTTPS configured endpoints and rejects embedded credentials", () => {
      assert.throws(() => createRpcClient({ primaryUrl: "http://rpc.example" }), /HTTPS/);
      assert.throws(() => createRpcClient({ primaryUrl: "https://user:pass@rpc.example" }), /HTTPS/);
      assert.throws(() => createRpcClient({}), /No Solana RPC provider/);
    });

    await test("blocks transaction submission and unlisted RPC methods", async () => {
      const client = createRpcClient({ primaryUrl: "https://helius.example", fetchImpl: async () => ok(1, {}) });
      await assert.rejects(() => client.call("sendTransaction", []), /read-only/);
      await assert.rejects(() => client.call("requestAirdrop", []), /read-only/);
    });

    await (async () => {
      const calls = [];
      const client = createRpcClient({
        primaryUrl: "https://helius.example",
        fallbackUrl: "https://alchemy.example",
        fetchImpl: async (url, options) => {
          const payload = JSON.parse(options.body);
          calls.push({ url, payload });
          if (url.includes("helius")) return { ok: false, status: 429, json: async () => ({}) };
          return ok(payload.id, { value: 42 });
        }
      });
      const result = await client.call("getSlot", []);
      assert.equal(result.provider, "alchemy");
      assert.equal(result.result.value, 42);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, "https://helius.example/");
      assert.equal(calls[1].url, "https://alchemy.example/");
      assert.equal(client.health()[0].state, "cooldown");
      assert.equal(client.health()[1].state, "available");
      passed++;
      process.stdout.write("PASS falls back from rate-limited Helius to Alchemy\n");
    })();

    await test("fails over when the primary provider returns malformed JSON", async () => {
      const calls = [];
      const client = createRpcClient({
        primaryUrl: "https://helius.example",
        fallbackUrl: "https://alchemy.example",
        fetchImpl: async (url, options) => {
          calls.push(url);
          if (url.includes("helius")) {
            return { ok: true, status: 200, json: async () => { throw new SyntaxError("malformed provider response"); } };
          }
          return ok(JSON.parse(options.body).id, { slot: 123 });
        }
      });
      const result = await client.call("getSlot", []);
      assert.equal(result.provider, "alchemy");
      assert.equal(result.result.slot, 123);
      assert.deepEqual(calls, ["https://helius.example/", "https://alchemy.example/"]);
    });

    await test("rejects a provider response with the wrong JSON-RPC version and uses fallback", async () => {
      const calls = [];
      const client = createRpcClient({
        primaryUrl: "https://helius.example",
        fallbackUrl: "https://alchemy.example",
        fetchImpl: async (url, options) => {
          calls.push(url);
          const id = JSON.parse(options.body).id;
          if (url.includes("helius")) {
            return { ok: true, status: 200, json: async () => ({ jsonrpc: "1.0", id, result: 7 }) };
          }
          return ok(id, 8);
        }
      });
      const result = await client.call("getSlot", []);
      assert.equal(result.provider, "alchemy");
      assert.equal(result.result, 8);
      assert.equal(calls.length, 2);
    });

    await test("does not fail over on application-level invalid-parameter errors", async () => {
      let calls = 0;
      const client = createRpcClient({
        primaryUrl: "https://helius.example",
        fallbackUrl: "https://alchemy.example",
        fetchImpl: async (url, options) => {
          calls++;
          const payload = JSON.parse(options.body);
          return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: payload.id, error: { code: -32602, message: "invalid params" } }) };
        }
      });
      await assert.rejects(() => client.call("getAccountInfo", ["bad"]), /method failed/);
      assert.equal(calls, 1);
    });

    await test("uses primary again after success and does not expose endpoint credentials in health", async () => {
      const client = createRpcClient({
        primaryUrl: "https://helius.example/secret-path",
        fallbackUrl: "https://alchemy.example/secret-path",
        fetchImpl: async (url, options) => ok(JSON.parse(options.body).id, null)
      });
      const result = await client.call("getHealth");
      assert.equal(result.provider, "helius");
      assert.equal(client.health()[0].state, "available");
      assert.equal(JSON.stringify(client.health()).includes("secret-path"), false);
    });

    await (async () => {
      let attempts = 0;
      const client = createRpcClient({
        primaryUrl: "https://helius.example",
        fallbackUrl: "https://alchemy.example",
        fetchImpl: async () => { attempts++; throw Object.assign(new Error("socket details"), { name: "TimeoutError" }); },
        timeoutMs: 1000,
        cooldownMs: 5000
      });
      await assert.rejects(() => client.call("getSlot"), /providers are temporarily unavailable/);
      assert.equal(attempts, 2);
      assert.equal(JSON.stringify(client.health()).includes("socket details"), false);
      passed++;
      process.stdout.write("PASS reports sanitized outage when both providers fail\n");
    })();

    process.stdout.write("\\n" + passed + " Solana RPC failover tests passed.\\n");
  } catch (error) {
    process.stderr.write(error.stack + "\\n");
    process.exitCode = 1;
  }
})();
