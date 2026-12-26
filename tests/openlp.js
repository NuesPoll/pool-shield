"use strict";

const assert = require("node:assert/strict");
const { listPools, getPool, getPoolHistory, validateAddress, BASE_URL } = require("../lib/openlp/meteora");

const ADDRESS = "So11111111111111111111111111111111111111112";
let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

(async () => {
  await test("list pools uses the official read-only API and normalizes pagination", async () => {
    let requested;
    const result = await listPools({ page: 2, pageSize: 5, query: "SOL-USDC", sortBy: "volume_24h:desc" }, {
      fetchImpl: async (url, options) => {
        requested = { url, options };
        return { ok: true, json: async () => ({ data: [{ address: ADDRESS }], total: 21, current_page: 2, page_size: 5 }) };
      }
    });
    assert.equal(requested.url.startsWith(BASE_URL + "/pools?"), true);
    assert.equal(requested.options.method, "GET");
    assert.match(requested.url, /page_size=5/);
    assert.match(requested.url, /query=SOL-USDC/);
    assert.equal(result.data.length, 1);
    assert.equal(result.total, 21);
    assert.equal(result.source, "meteora_dlmm_data_api");
  });

  await test("rejects unsafe pagination and oversized queries", async () => {
    await assert.rejects(() => listPools({ page: 0 }), /page must be/);
    await assert.rejects(() => listPools({ pageSize: 1001 }), /pageSize must be/);
    await assert.rejects(() => listPools({ query: "x".repeat(121) }), /query is invalid/);
  });

  await test("pool lookup validates address and encodes path", async () => {
    let requested;
    const result = await getPool(ADDRESS, {
      fetchImpl: async (url) => {
        requested = url;
        return { ok: true, json: async () => ({ address: ADDRESS, active_bin_id: 123 }) };
      }
    });
    assert.equal(requested, BASE_URL + "/pools/" + ADDRESS);
    assert.equal(result.data.active_bin_id, 123);
  });

  await test("rejects malformed addresses before making a request", async () => {
    let called = false;
    await assert.rejects(() => getPool("not-a-solana-address", {
      fetchImpl: async () => { called = true; }
    }), /valid 32-byte Solana pool address/);
    assert.equal(called, false);
    assert.equal(validateAddress(ADDRESS), ADDRESS);
    assert.throws(() => validateAddress("2".repeat(32)), /32-byte Solana pool address/);
  });

  await test("fails closed on non-OK and malformed API responses", async () => {
    await assert.rejects(() => listPools({}, {
      fetchImpl: async () => ({ ok: false, status: 429 })
    }), /failed \(429\)/);
    await assert.rejects(() => listPools({}, {
      fetchImpl: async () => ({ ok: true, json: async () => ({ pools: [] }) })
    }), /missing its data array/);
  });

  process.stdout.write("\n" + passed + " OpenLP tests passed.\n");
})().catch((error) => {
  process.stderr.write(error.stack + "\n");
  process.exitCode = 1;
});
