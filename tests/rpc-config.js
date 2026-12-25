"use strict";

const assert = require("node:assert/strict");
const { _cleanRpc, _rpcUrlFromEnv } = require("../lib/scan");

const originalEnv = process.env.NODE_ENV;
try {
  process.env.NODE_ENV = "production";
  assert.equal(_cleanRpc("https://rpc.example.com"), "https://rpc.example.com/");
  assert.equal(_cleanRpc("wss://rpc.example.com"), "https://rpc.example.com/");
  assert.throws(() => _cleanRpc("http://rpc.example.com"), /HTTPS/);
  assert.throws(() => _cleanRpc("https://user:secret@rpc.example.com"), /credentials/);
  assert.throws(() => _cleanRpc("https://rpc.example.com/#fragment"), /fragments/);
  assert.throws(() => _cleanRpc("not a url"), /valid HTTPS endpoint/);
  assert.throws(() => _cleanRpc("http://127.0.0.1:8899"), /HTTPS/);

  process.env.NODE_ENV = "development";
  assert.equal(_cleanRpc("http://127.0.0.1:8899"), "http://127.0.0.1:8899/");
  assert.equal(_cleanRpc("http://localhost:8899"), "http://localhost:8899/");
  assert.throws(() => _cleanRpc("http://10.0.0.8:8899"), /HTTPS/);

  assert.equal(_rpcUrlFromEnv({ HELIUS_RPC_URL: "https://helius.example", SOLANA_RPC_URL: "https://solana.example", ALCHEMY_RPC_URL: "https://alchemy.example" }), "https://helius.example/");
  assert.equal(_rpcUrlFromEnv({ SOLANA_RPC_URL: "https://solana.example", ALCHEMY_RPC_URL: "https://alchemy.example" }), "https://solana.example/");
  assert.equal(_rpcUrlFromEnv({ HELIUS_RPC_URL: " ", SOLANA_RPC_URL: "https://solana.example" }), "https://solana.example/");
  assert.equal(_rpcUrlFromEnv({ ALCHEMY_RPC_URL: "https://alchemy.example" }), "https://alchemy.example/");
  assert.equal(_rpcUrlFromEnv({ RPC_URL: "https://legacy.example" }), "https://legacy.example/");
  assert.equal(_rpcUrlFromEnv({ RPC_URL: "https://legacy.example", ALCHEMY_RPC_URL: "https://alchemy.example" }), "https://legacy.example/");

  process.stdout.write("Solana RPC configuration security checks passed.\\n");
} finally {
  if (originalEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalEnv;
}
