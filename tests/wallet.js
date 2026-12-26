// Behavioural tests for the optional, read-only wallet connector.
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const source = fs.readFileSync(require("path").join(__dirname, "../public/wallet.js"), "utf8");

class Element {
  constructor(attrs = {}) {
    this.hidden = false; this.disabled = false; this.textContent = "";
    this.attrs = attrs; this.listeners = {}; this.focused = false;
  }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  setAttribute(name, value) { this.attrs[name] = value; }
  getAttribute(name) { return this.attrs[name] || null; }
  focus() { this.focused = true; }
  closest(selector) { return selector === "[data-wallet-choice]" && this.attrs["data-wallet-choice"] ? this : null; }
  async click() { if (this.listeners.click) await this.listeners.click({ target: this }); }
  querySelector(selector) { return this.choices?.[selector] || null; }
}

function harness({ userAgent = "Android", provider = null } = {}) {
  const connect = new Element();
  const status = new Element();
  const close = new Element();
  const picker = new Element();
  const phantomChoice = new Element({ "data-wallet-choice": "phantom" });
  const solflareChoice = new Element({ "data-wallet-choice": "solflare" });
  const wcChoice = new Element({ "data-wallet-choice": "walletconnect" });
  picker.choices = {
    '[data-wallet-choice="phantom"]': phantomChoice,
    '[data-wallet-choice="solflare"]': solflareChoice
  };
  const ids = {
    "wallet-connect": connect, "wallet-status": status,
    "wallet-picker": picker, "wallet-picker-close": close, pcm: new Element()
  };
  const document = {
    activeElement: connect,
    getElementById: (id) => ids[id] || null,
    addEventListener: () => {}
  };
  const window = { location: { href: "https://pool-shield-lautech.vercel.app/?x=1", origin: "https://pool-shield-lautech.vercel.app" } };
  if (provider) window.phantom = { solana: provider };
  vm.runInNewContext(source, { document, window, navigator: { userAgent }, console });
  return { ids, choices: { phantomChoice, solflareChoice, wcChoice }, window };
}

(async () => {
  let pass = 0, fail = 0;
  async function test(name, fn) {
    try { await fn(); pass++; console.log("PASS", name); }
    catch (error) { fail++; console.error("FAIL", name, error); }
  }

  await test("Connect wallet opens a picker with Phantom, Solflare and WalletConnect", async () => {
    const { ids, choices } = harness();
    await ids["wallet-connect"].click();
    assert.strictEqual(ids["wallet-picker"].hidden, false);
    assert.strictEqual(choices.phantomChoice.focused, true);
    assert.strictEqual(choices.wcChoice.disabled, false);
  });

  await test("closing the picker restores focus to Connect wallet", async () => {
    const { ids } = harness();
    await ids["wallet-connect"].click();
    await ids["wallet-picker-close"].click();
    assert.strictEqual(ids["wallet-picker"].hidden, true);
    assert.strictEqual(ids["wallet-connect"].focused, true);
  });

  await test("mobile Phantom selection opens its official in-app browser link", async () => {
    const { ids, choices, window } = harness();
    await ids["wallet-connect"].click();
    await ids["wallet-picker"].listeners.click({ target: choices.phantomChoice });
    assert.ok(window.location.href.startsWith("https://phantom.com/ul/browse/"));
    assert.match(ids["wallet-status"].textContent, /Opening Phantom/);
  });

  await test("desktop without selected wallet reports provider not detected", async () => {
    const { ids, choices } = harness({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" });
    await ids["wallet-connect"].click();
    await ids["wallet-picker"].listeners.click({ target: choices.solflareChoice });
    assert.match(ids["wallet-status"].textContent, /Solflare was not detected/);
    assert.strictEqual(ids["wallet-picker"].hidden, false);
  });

  await test("selected Phantom connects and exposes only public key in read-only state", async () => {
    const provider = {
      isPhantom: true,
      publicKey: { toBase58: () => "AbCdEf123456789012345678901234567890123456" },
      connect: async () => ({ publicKey: { toBase58: () => "AbCdEf123456789012345678901234567890123456" } }),
      on: () => {}
    };
    const { ids, choices } = harness({ userAgent: "Desktop", provider });
    await ids["wallet-connect"].click();
    await ids["wallet-picker"].listeners.click({ target: choices.phantomChoice });
    assert.match(ids["wallet-status"].textContent, /Connected/);
    assert.match(ids["wallet-status"].textContent, /read-only/);
    assert.strictEqual(ids["wallet-picker"].hidden, true);
    assert.match(ids["wallet-connect"].textContent, /Disconnect/);
  });

  await test("WalletConnect stays unavailable until project configuration exists", async () => {
    const { ids, choices } = harness();
    await ids["wallet-connect"].click();
    await ids["wallet-picker"].listeners.click({ target: choices.wcChoice });
    assert.match(ids["wallet-status"].textContent, /Reown project ID/);
    assert.strictEqual(ids["wallet-picker"].hidden, false);
  });

  console.log("\\n" + pass + " passed, " + fail + " failed");
  process.exitCode = fail ? 1 : 0;
})();