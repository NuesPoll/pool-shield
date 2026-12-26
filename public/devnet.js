(() => {
  "use strict";
  const DEVNET_RPC = "https://api.devnet.solana.com";
  const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
  const button = document.getElementById("devnet-check");
  const status = document.getElementById("devnet-status");
  const metrics = document.getElementById("devnet-metrics");
  const balanceNode = document.getElementById("devnet-balance");
  const walletNode = document.getElementById("devnet-wallet");
  if (!button || !status || !metrics || !balanceNode || !walletNode) return;
  async function rpc(method, params) {
    const response = await fetch(DEVNET_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
      redirect: "error"
    });
    if (!response.ok) throw new Error("Solana Devnet RPC returned HTTP " + response.status + ".");
    const body = await response.json();
    if (!body || body.error || !Object.prototype.hasOwnProperty.call(body, "result")) {
      throw new Error("Solana Devnet RPC returned an invalid response.");
    }
    return body.result;
  }
  function shorten(value) {
    return value.length > 14 ? value.slice(0, 6) + "…" + value.slice(-5) : value;
  }
  button.addEventListener("click", async () => {
    const wallet = window.poolShieldWallet;
    const provider = wallet && wallet.getProvider();
    const publicKey = wallet && wallet.getPublicKey();
    if (!provider || !publicKey) {
      status.textContent = "Connect Phantom or Solflare first. WalletConnect is not enabled yet.";
      metrics.hidden = true;
      return;
    }
    button.disabled = true;
    metrics.hidden = true;
    status.textContent = "Checking the Devnet network and wallet address…";
    try {
      const genesis = await rpc("getGenesisHash", []);
      if (genesis !== DEVNET_GENESIS) {
        throw new Error("The RPC endpoint did not identify as Solana Devnet. No transaction is permitted.");
      }
      const result = await rpc("getBalance", [publicKey, { commitment: "confirmed" }]);
      if (!result || !Number.isSafeInteger(result.value) || result.value < 0) {
        throw new Error("The wallet balance response was invalid.");
      }
      balanceNode.textContent = (result.value / 1000000000).toFixed(4) + " SOL";
      walletNode.textContent = shorten(publicKey);
      metrics.hidden = false;
      status.textContent = "Devnet RPC verified. Wallet address and balance read successfully. Signing remains disabled.";
    } catch (error) {
      status.textContent = error && typeof error.message === "string"
        ? error.message
        : "Could not verify the Devnet connection. Please try again.";
    } finally {
      button.disabled = false;
    }
  });
  if (window.poolShieldWallet && typeof window.poolShieldWallet.onChange === "function") {
    window.poolShieldWallet.onChange(() => {
      metrics.hidden = true;
      status.textContent = "Wallet state changed. Verify the Devnet connection again.";
    });
  }
})();