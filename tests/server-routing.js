"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Server exited before becoming ready.");
    try { return await fetch(url); }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  throw new Error("Server did not become ready.");
}

(async () => {
  const port = await reservePort();
  const child = spawn(process.execPath, [path.join(__dirname, "../server.js")], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk.toString(); });
  const base = "http://127.0.0.1:" + port;
  try {
    const home = await waitForServer(base + "/", child);
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);

    const malformedPath = await fetch(base + "/%E0%A4%A");
    assert.equal(malformedPath.status, 400, "Malformed percent-encoding must be rejected without crashing the server.");

    const poolPage = await fetch(base + "/pools.html");
    assert.equal(poolPage.status, 200);
    assert.match(await poolPage.text(), /Pool Explorer/);

    const unknownView = await fetch(base + "/api/openlp/pools?view=unknown");
    assert.equal(unknownView.status, 400, "OpenLP API path must route to the API handler, not a static 404.");

    const duplicate = await fetch(base + "/api/openlp/pools?page=1&page=2");
    assert.equal(duplicate.status, 400, "Repeated query parameters must remain arrays and be rejected.");


    const binWindow = await fetch(base + "/api/openlp/bin-window?address=bad&leftBins=1&rightBins=1");
    assert.equal(binWindow.status, 400, "DLMM bin-window route must be dispatched to its validating API handler.");
    const devnetQuote = await fetch(base + "/api/openlp/devnet-position-quote?address=bad&minBinId=1&maxBinId=2&strategy=Spot");
    assert.equal(devnetQuote.status, 400, "Devnet position quote route must reach its validating API handler.");
    const simulationBadBody = await fetch(base + "/api/openlp/devnet-position-simulation", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    assert.equal(simulationBadBody.status, 400, "Malformed Devnet simulation JSON must be rejected.");
    const simulationMissingFields = await fetch(base + "/api/openlp/devnet-position-simulation", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(simulationMissingFields.status, 400, "Devnet simulation must validate required inputs.");
    const admin = await fetch(base + "/admin/");
    assert.equal(admin.status, 404, "The public application must not serve the private admin application.");

    console.log("Server routing integration checks passed");
  } catch (error) {
    if (stderr) process.stderr.write(stderr);
    throw error;
  } finally { child.kill("SIGTERM"); }
})().catch(error => { console.error(error); process.exitCode = 1; });
