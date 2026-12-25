"use strict";

const assert = require("node:assert/strict");
const { createRpcClient } = require("../lib/solana/rpc-client");
const { createRpcFetch } = require("../lib/solana/rpc-fetch-adapter");

(async () => {
  assert.throws(() => createRpcClient({ primaryUrl: "http://rpc.example" }), /HTTPS/);
  assert.throws(() => createRpcClient({ primaryUrl: "https://user:pass@rpc.example" }), /HTTPS/);
  assert.throws(() => createRpcClient({ primaryUrl: "https://rpc.example/#fragment" }), /HTTPS/);

  const calls = [];
  const client = createRpcClient({
    primaryUrl: "https://helius.example",
    fallbackUrl: "https://alchemy.example",
    cooldownMs: 1000,
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.includes("helius")) return { ok: false, status: 429, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: JSON.parse(init.body).id, result: { value: 12 } }) };
    }
  });
  const result = await client.call("getBalance", ["wallet"]);
  assert.deepEqual(result.result, { value: 12 });
  assert.equal(result.provider, "alchemy");
  assert.equal(calls.length, 2);
  await assert.rejects(() => client.call("sendTransaction", ["signed"]), /read-only/);

  const adapter = createRpcFetch({ call: async (method, params) => {
    assert.equal(method, "getSlot");
    assert.deepEqual(params, []);
    return { result: 123, provider: "helius" };
  } });
  const response = await adapter("https://unused.example", {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "getSlot", params: [] })
  });
  assert.equal(response.ok, true);
  assert.deepEqual(await response.json(), { jsonrpc: "2.0", id: 7, result: 123 });

  const denied = await adapter("https://unused.example", {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 8, method: "sendTransaction", params: ["x"] })
  });
  assert.equal((await denied.json()).error.code, -32601);
  console.log("Solana RPC integration checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
