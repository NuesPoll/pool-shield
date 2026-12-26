(() => {
  "use strict";

  const button = document.getElementById("wallet-connect");
  const status = document.getElementById("wallet-status");
  const picker = document.getElementById("wallet-picker");
  const closePicker = document.getElementById("wallet-picker-close");
  if (!button || !status || !picker) return;

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let provider = null;
  let connectedKey = null;
  let busy = false;
  let lastFocused = null;
  let walletStateListener = null;

  const isPidgin = () => document.getElementById("pcm")?.getAttribute("aria-pressed") === "true";
  const message = (en, pcm) => isPidgin() ? pcm : en;
  const shorten = (key) => key.length > 14 ? key.slice(0, 6) + "…" + key.slice(-5) : key;

  function findProvider(wallet) {
    if (wallet === "phantom") {
      const candidate = window.phantom?.solana || window.solana;
      return candidate?.isPhantom === true ? candidate : null;
    }
    if (wallet === "solflare") {
      const candidate = window.solflare || window.solana;
      return candidate?.isSolflare === true ? candidate : null;
    }
    return null;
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
    button.textContent = connectedKey
      ? message("Disconnect wallet", "Disconnect wallet")
      : message("Connect wallet", "Connect wallet");
    button.setAttribute("aria-label", connectedKey
      ? "Disconnect wallet " + shorten(connectedKey)
      : message("Connect a wallet (optional)", "Connect wallet (optional)"));
    status.textContent = connectedKey
      ? message("Connected · " + shorten(connectedKey) + " · read-only", "Connected · " + shorten(connectedKey) + " · read-only")
      : message("Optional · read-only connection", "Optional · read-only connection");
    button.disabled = busy;
    window.poolShieldWallet = Object.freeze({
      getProvider: () => provider,
      getPublicKey: () => connectedKey,
      onChange: (listener) => {
        walletStateListener = typeof listener === "function" ? listener : null;
      }
    });
    if (walletStateListener) walletStateListener(connectedKey ? { publicKey: connectedKey } : null);
  }

  function openPicker() {
    lastFocused = document.activeElement;
    picker.hidden = false;
    const firstChoice = picker.querySelector('[data-wallet-choice="phantom"]');
    if (firstChoice) firstChoice.focus();
  }

  function hidePicker() {
    picker.hidden = true;
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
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

  async function connectInjected(wallet) {
    const candidate = findProvider(wallet);
    if (!candidate || typeof candidate.connect !== "function") {
      if (isMobile) {
        const url = window.location.href;
        const origin = window.location.origin;
        const deepLink = wallet === "phantom"
          ? "https://phantom.com/ul/browse/" + encodeURIComponent(url) + "?ref=" + encodeURIComponent(origin)
          : "https://solflare.com/ul/v1/browse/" + encodeURIComponent(url) + "?ref=" + encodeURIComponent(origin);
        status.textContent = message(
          "Opening " + (wallet === "phantom" ? "Phantom" : "Solflare") + ". Complete the connection inside its app browser.",
          "Opening wallet app. Complete the connection inside the app browser."
        );
        window.location.href = deepLink;
        return;
      }
      status.textContent = message(
        (wallet === "phantom" ? "Phantom" : "Solflare") + " was not detected. Install its browser extension and try again.",
        "Wallet no show. Install the browser extension and try again."
      );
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
      status.textContent = message("Connected · " + shorten(key) + " · read-only", "Connected · " + shorten(key) + " · read-only");
      hidePicker();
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
    openPicker();
  });

  picker.addEventListener("click", async (event) => {
    if (event.target === picker) {
      hidePicker();
      return;
    }
    const choice = event.target.closest("[data-wallet-choice]");
    if (!choice || choice.disabled || busy) return;
    const wallet = choice.getAttribute("data-wallet-choice");
    if (wallet === "walletconnect") {
      status.textContent = message(
        "WalletConnect is visible but not enabled yet. Add the Pool Shield Reown project ID before activating it.",
        "WalletConnect setup still dey pending. Add the Reown project ID first."
      );
      return;
    }
    await connectInjected(wallet);
  });

  if (closePicker) closePicker.addEventListener("click", hidePicker);
  document.addEventListener("keydown", (event) => {
    if (picker.hidden) return;
    if (event.key === "Escape") {
      hidePicker();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = Array.from(picker.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) {
      event.preventDefault();
      picker.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !picker.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !picker.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });
  document.addEventListener("pool-shield:language", render);
  render();
})();