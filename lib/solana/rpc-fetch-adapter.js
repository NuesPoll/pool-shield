"use strict";

/**
 * Adapts the read-only failover client to the fetch contract used by
 * @solana/web3.js Connection. It deliberately rejects batches and writes.
 */
function createRpcFetch(rpcClient) {
  if (!rpcClient || typeof rpcClient.call !== "function") throw new TypeError("A read-only RPC client is required.");
  return async function rpcFetch(_url, init = {}) {
    if (init.method && init.method.toUpperCase() !== "POST") {
      return response({ error: { code: -32600, message: "Invalid request method." } }, 405);
    }
    let request;
    try { request = JSON.parse(init.body); } catch {
      return response({ error: { code: -32700, message: "Parse error." } }, 400);
    }
    if (!request || Array.isArray(request) || request.jsonrpc !== "2.0" ||
        !Number.isSafeInteger(request.id) || typeof request.method !== "string" ||
        (request.params !== undefined && !Array.isArray(request.params))) {
      return response({ jsonrpc: "2.0", id: request?.id ?? null, error: { code: -32600, message: "Invalid request." } }, 400);
    }
    try {
      const outcome = await rpcClient.call(request.method, request.params || []);
      return response({ jsonrpc: "2.0", id: request.id, result: outcome.result }, 200);
    } catch (error) {
      const unavailable = error && error.status === 503;
      return response({
        jsonrpc: "2.0", id: request.id,
        error: { code: unavailable ? -32005 : -32601, message: unavailable ? "RPC providers unavailable." : "RPC method failed." }
      }, unavailable ? 503 : 200);
    }
  };
}

function response(payload, status) {
  const body = JSON.stringify(payload);
  if (typeof Response === "function") {
    return new Response(body, { status, headers: { "content-type": "application/json" } });
  }
  return { ok: status >= 200 && status < 300, status, json: async () => payload, text: async () => body };
}

module.exports = { createRpcFetch };
