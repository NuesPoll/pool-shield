"use strict";

const assert = require("node:assert/strict");
const {
  DEVNET_GENESIS_HASH,
  DEFAULT_DEVNET_RPC_URL,
  DevnetExecutionError,
  resolveDevnetRpcUrl,
  assertDevnetCluster,
  verifyDevnetGenesis
} = require("../lib/openlp/devnet-execution-guard");

(async () => {
  assert.equal(resolveDevnetRpcUrl({}, {}), DEFAULT_DEVNET_RPC_URL + "/");
  assert.equal(resolveDevnetRpcUrl({}, { SOLANA_DEVNET_RPC_URL: "https://rpc.example.test/devnet" }), "https://rpc.example.test/devnet");
  assert.throws(() => resolveDevnetRpcUrl({ rpcUrl: "http://localhost:8899" }), DevnetExecutionError);
  assert.throws(() => resolveDevnetRpcUrl({ rpcUrl: "https://user:secret@example.test" }), /without embedded credentials/);
  assert.throws(() => resolveDevnetRpcUrl({ rpcUrl: "https://rpc.example.test/#fragment" }), /without embedded credentials/);
  assert.equal(assertDevnetCluster("devnet"), "devnet");
  assert.throws(() => assertDevnetCluster("mainnet-beta"), /restricted to Solana Devnet/);
  assert.throws(() => assertDevnetCluster(undefined), /restricted to Solana Devnet/);

  assert.deepEqual(await verifyDevnetGenesis({ getGenesisHash: async () => DEVNET_GENESIS_HASH }), {
    cluster: "devnet",
    genesisHash: DEVNET_GENESIS_HASH
  });
  await assert.rejects(
    verifyDevnetGenesis({ getGenesisHash: async () => "mainnet-genesis" }),
    error => error instanceof DevnetExecutionError && error.code === "WRONG_GENESIS"
  );
  await assert.rejects(
    verifyDevnetGenesis({ getGenesisHash: async () => { throw new Error("provider details must not leak"); } }),
    error => error instanceof DevnetExecutionError && error.code === "GENESIS_CHECK_FAILED" && !error.message.includes("provider details")
  );
  await assert.rejects(verifyDevnetGenesis({}), /connection is required/);

  console.log("Devnet execution guard checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
