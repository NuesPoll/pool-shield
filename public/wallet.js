(() => {
  "use strict";

  const button = document.getElementById("wallet-connect");
  const status = document.getElementById("wallet-status");
  const mobileHelp = document.getElementById("wallet-mobile-help");
  const phantomLink = document.getElementById("wallet-open-phantom");
  const solflareLink = document.getElementById("wallet-open-solflare");
  if (!button || !status) return;

  const isMobileBrowser = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const pageUrl = window.location.href;
  const appOrigin = window.location.origin;
  if (phantomLink) phantomLink.href = "https://phantom.com/ul/browse/" + encodeURIComponent(pageUrl) + "?ref=" + encodeURIComponent(appOrigin);
  if (solflareLink) solflareLink.href = "https://solflare.com/ul/v1/browse/" + encodeURIComponent(pageUrl) + "?ref=" + encodeURIComponent(appOrigin);

  let provider = null;
  let connectedKey = null;
  let busy = false;

  const isPidgin = () => document.getElementById("pcm")?.getAttribute("aria-pressed") === "true";
  const message = (en, pcm) => isPidgin() ? pcm : en;
  const shorten = (key) => key.length > 14 ? key.slice(0, 6) + "…" + key.slice(-5) : key;

  function findProvider() {
    const candidates = [
      window.phantom?.solana,
      window.solflare,
      window.solana
    ].filter(Boolean);
    return candidates.find((candidate) =>
      candidate.isPhantom === true || candidate.isSolflare === true ||
      candidate === window.phantom?.solana || candidate === window.solflare
    ) || null;
  }

  function publicKeyOf(value) {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (typeof value.toBase58 === "function") return value.toBase58();
    if (typeof value.toString === "function") {
      const result = value.toString();
      return result === "[object Object]" ? "" : result;
    }
    return "";
  }

  function render() {
    if (connectedKey) {
      button.textContent = message("Disconnect wallet", "Disconnect wallet");
      button.setAttribute("aria-label", message("Disconnect wallet " + shorten(connectedKey), "Disconnect wallet " + shorten(connectedKey)));
      status.textContent = message("Connected · " + shorten(connectedKey) + " · read-only", "Connected · " + shorten(connectedKey) + " · read-only");
    } else {
      button.textContent = message("Connect wallet", "Connect wallet");
      button.setAttribute("aria-label", message("Connect a wallet (optional)", "Connect wallet (optional)"));
      status.textContent = message("Optional · read-only connection", "Optional · read-only connection");
    }
    button.disabled = busy;
    if (mobileHelp) mobileHelp.hidden = Boolean(connectedKey) || !isMobileBrowser;
  }

  function onAccountChanged(key) {
    connectedKey = publicKeyOf(key);
    if (!connectedKey) provider = null;
    render();
  }

  async function disconnect() {
    const active = provider;
    provider = null;
    connectedKey = null;
    try {
      if (active && typeof active.disconnect === "function") await active.disconnect();
    } catch (error) {
      console.warn("Pool Shield wallet disconnect did not complete.", error);
    }
    render();
  }

  button.addEventListener("click", async () => {
    if (busy) return;
    if (connectedKey) {
      busy = true;
      render();
      await disconnect();
      busy = false;
      render();
      return;
    }

    const candidate = findProvider();
    if (!candidate || typeof candidate.connect !== "function") {
      status.textContent = isMobileBrowser
        ? message(
            "Chrome on mobile cannot connect to wallet apps directly. Open Pool Shield inside Phantom or Solflare using the buttons below.",
            "Chrome for phone no fit connect wallet directly. Open Pool Shield inside Phantom or Solflare with the buttons below."
          )
        : message(
            "No browser wallet was detected. Install the Phantom or Solflare browser extension, then reload this page.",
            "No browser wallet show. Install Phantom or Solflare browser extension, then reload this page."
          );
      if (mobileHelp) mobileHelp.hidden = !isMobileBrowser;
      return;
    }

    busy = true;
    render();
    try {
      const result = await candidate.connect({ onlyIfTrusted: false });
      const key = publicKeyOf(result?.publicKey || candidate.publicKey);
      if (!key) throw new Error("Wallet did not return a public key.");
      provider = candidate;
      connectedKey = key;
      if (typeof candidate.on === "function") {
        candidate.on("accountChanged", onAccountChanged);
        candidate.on("disconnect", () => onAccountChanged(null));
      }
      status.textContent = message(
        "Connected · " + shorten(key) + " · read-only",
        "Connected · " + shorten(key) + " · read-only"
      );
    } catch (error) {
      const code = Number(error?.code);
      status.textContent = code === 4001
        ? message("Connection request was declined.", "You decline the connection.")
        : message("Wallet connection failed. Check the wallet and try again.", "Wallet connection no work. Check wallet and try again.");
      console.warn("Pool Shield wallet connection failed.", error);
    } finally {
      busy = false;
      render();
    }
  });

  document.addEventListener("pool-shield:language", render);
  render();
})();
