// Behavioural tests for the optional, read-only wallet connector.
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const source = fs.readFileSync(require("path").join(__dirname, "../public/wallet.js"), "utf8");

class Element {
  constructor() { this.hidden = false; this.disabled = false; this.textContent = ""; this.href = ""; this.attrs = {}; this.listeners = {}; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  setAttribute(name, value) { this.attrs[name] = value; }
  getAttribute(name) { return this.attrs[name] || null; }
  async click() { if (this.listeners.click) await this.listeners.click(); }
}

function harness({ userAgent = "Android", provider = null } = {}) {
  const ids = Object.fromEntries(["wallet-connect", "wallet-status", "wallet-mobile-help", "wallet-open-phantom", "wallet-open-solflare", "pcm"].map((id) => [id, new Element()]));
  const document = {
    getElementById: (id) => ids[id] || null,
    addEventListener: () => {}
  };
  const window = { location: { href: "https://pool-shield-lautech.vercel.app/?x=1", origin: "https://pool-shield-lautech.vercel.app" } };
  if (provider) window.phantom = { solana: provider };
  vm.runInNewContext(source, { document, window, navigator: { userAgent }, console });
  return { ids, window };
}

(async () => {
  let pass = 0, fail = 0;
  async function test(name, fn) {
    try { await fn(); pass++; console.log("PASS", name); }
    catch (error) { fail++; console.error("FAIL", name, error); }
  }

  await test("mobile without injected wallet shows supported in-app browser links", async () => {
    const { ids } = harness();
    assert.strictEqual(ids["wallet-mobile-help"].hidden, false);
    assert.ok(ids["wallet-open-phantom"].href.startsWith("https://phantom.com/ul/browse/"));
    assert.ok(ids["wallet-open-solflare"].href.startsWith("https://solflare.com/ul/v1/browse/"));
    await ids["wallet-connect"].click();
    assert.match(ids["wallet-status"].textContent, /Chrome on mobile cannot connect/);
    assert.strictEqual(ids["wallet-mobile-help"].hidden, false);
  });

  await test("desktop without wallet explains extension requirement and hides mobile links", async () => {
    const { ids } = harness({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" });
    assert.strictEqual(ids["wallet-mobile-help"].hidden, true);
    await ids["wallet-connect"].click();
    assert.match(ids["wallet-status"].textContent, /Install the Phantom or Solflare/);
  });

  await test("connect exposes only public key and read-only status", async () => {
    const provider = {
      isPhantom: true,
      publicKey: { toBase58: () => "AbCdEf123456789012345678901234567890123456" },
      connect: async () => ({ publicKey: { toBase58: () => "AbCdEf123456789012345678901234567890123456" } }),
      on: (name, fn) => { provider.events[name] = fn; },
      events: {}
    };
    const { ids } = harness({ userAgent: "Desktop", provider });
    await ids["wallet-connect"].click();
    assert.match(ids["wallet-status"].textContent, /Connected/);
    assert.match(ids["wallet-status"].textContent, /read-only/);
    assert.match(ids["wallet-connect"].textContent, /Disconnect/);
    assert.strictEqual(ids["wallet-mobile-help"].hidden, true);
  });

  await test("disconnect clears the public key and returns to optional state", async () => {
    let disconnected = false;
    const provider = {
      isPhantom: true,
      connect: async () => ({ publicKey: { toString: () => "WalletPublicKey123456789" } }),
      disconnect: async () => { disconnected = true; },
      on: () => {}
    };
    const { ids } = harness({ userAgent: "Desktop", provider });
    await ids["wallet-connect"].click();
    await ids["wallet-connect"].click();
    assert.strictEqual(disconnected, true);
    assert.match(ids["wallet-status"].textContent, /Optional/);
    assert.match(ids["wallet-connect"].textContent, /Connect/);
  });

  await test("declined connection is reported without treating it as connected", async () => {
    const provider = { isPhantom: true, connect: async () => { const error = new Error("declined"); error.code = 4001; throw error; } };
    const { ids } = harness({ userAgent: "Desktop", provider });
    await ids["wallet-connect"].click();
    assert.match(ids["wallet-status"].textContent, /declined/);
    assert.match(ids["wallet-connect"].textContent, /Connect/);
  });

  console.log("\\n" + pass + " passed, " + fail + " failed");
  process.exitCode = fail ? 1 : 0;
})();
