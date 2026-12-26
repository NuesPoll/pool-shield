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
    const verificationGeneration = walletVerificationGeneration;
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
      const currentWallet = window.poolShieldWallet;
      if (verificationGeneration !== walletVerificationGeneration || !currentWallet ||
          currentWallet.getProvider() !== provider || currentWallet.getPublicKey() !== publicKey) {
        throw new Error("Wallet changed during verification. Please verify the current wallet again.");
      }
      if (!result || !Number.isSafeInteger(result.value) || result.value < 0) {
        throw new Error("The wallet balance response was invalid.");
      }
      balanceNode.textContent = (result.value / 1000000000).toFixed(4) + " SOL";
      walletNode.textContent = shorten(publicKey);
      metrics.hidden = false;
      verifiedWalletAddress = publicKey;
      status.textContent = "Devnet RPC verified. Wallet address and balance read successfully. Signing remains disabled.";
    } catch (error) {
      status.textContent = error && typeof error.message === "string"
        ? error.message
        : "Could not verify the Devnet connection. Please try again.";
    } finally {
      button.disabled = false;
    }
  });
  let verifiedPoolAddress = null;
  let verifiedWalletAddress = null;
  let walletVerificationGeneration = 0;
  let poolLoadGeneration = 0;
  let positionInputGeneration = 0;
  let pendingPositionSimulation = null;
  const positionForm = document.getElementById("devnet-position-form");
  const minBinInput = document.getElementById("devnet-min-bin");
  const maxBinInput = document.getElementById("devnet-max-bin");
  const strategyInput = document.getElementById("devnet-strategy");
  const quoteButton = document.getElementById("devnet-position-quote");
  const quoteResult = document.getElementById("devnet-position-result");
  const quoteCost = document.getElementById("devnet-position-cost");
  const quoteDetails = document.getElementById("devnet-position-details");
  const amountXInput = document.getElementById("devnet-amount-x");
  const amountYInput = document.getElementById("devnet-amount-y");
  const simulateButton = document.getElementById("devnet-position-simulate");
  const simulationResult = document.getElementById("devnet-simulation-result");
  const simulationSummary = document.getElementById("devnet-simulation-summary");
  const poolInput = document.getElementById("devnet-pool-address");
  const poolButton = document.getElementById("devnet-pool-check");
  const poolResult = document.getElementById("devnet-pool-result");
  const poolTitle = document.getElementById("devnet-pool-title");
  const poolMeta = document.getElementById("devnet-pool-meta");
  const poolMints = document.getElementById("devnet-pool-mints");
  const poolActive = document.getElementById("devnet-pool-active");

  if (poolInput) {
    poolInput.addEventListener("input", () => {
      poolLoadGeneration++;
      positionInputGeneration++;
      verifiedPoolAddress = null;
      pendingPositionSimulation = null;
      if (positionForm) positionForm.hidden = true;
      if (poolResult) poolResult.hidden = true;
      if (quoteResult) quoteResult.hidden = true;
      if (simulationResult) simulationResult.hidden = true;
    });
  }

  if (poolInput && poolButton && poolResult && poolTitle && poolMeta && poolMints && poolActive) {
    poolButton.addEventListener("click", async () => {
      const address = poolInput.value.trim();
      if (!address) {
        status.textContent = "Enter a Meteora DLMM pool address on Devnet.";
        return;
      }
      const loadGeneration = ++poolLoadGeneration;
      poolButton.disabled = true;
      poolButton.textContent = "Loading pool…";
      poolResult.hidden = true;
      status.textContent = "Loading pool state from Meteora on Devnet…";
      try {
        const response = await fetch("/api/openlp/devnet-pool?address=" + encodeURIComponent(address), {
          method: "GET",
          headers: { accept: "application/json" },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(15000)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data && data.error ? data.error : "Devnet pool check failed.");
        if (loadGeneration !== poolLoadGeneration || poolInput.value.trim() !== address) return;
        if (data.cluster !== "devnet" || data.readOnly !== true || !data.activeBin) {
          throw new Error("The pool response did not pass Devnet safety checks.");
        }
        verifiedPoolAddress = data.poolAddress;
        pendingPositionSimulation = null;
        simulationResult.hidden = true;
        amountXInput.value = "";
        amountYInput.value = "";
        amountXInput.placeholder = "Token X · " + data.tokenXDecimals + " decimals";
        amountYInput.placeholder = "Token Y · " + data.tokenYDecimals + " decimals";
        minBinInput.value = String(data.activeBin.binId - 10);
        maxBinInput.value = String(data.activeBin.binId + 10);
        positionForm.hidden = false;
        quoteResult.hidden = true;
        poolTitle.textContent = "Verified Meteora DLMM pool · Devnet";
        poolMeta.textContent = "Pool: " + data.poolAddress + " · Bin step: " + (data.binStep || "Unavailable");
        poolMints.textContent = "Token X: " + data.tokenXMint + " (" + data.tokenXDecimals + " decimals) · Token Y: " + data.tokenYMint + " (" + data.tokenYDecimals + " decimals)";
        poolActive.textContent = "Active bin: " + data.activeBin.binId + " · Price: " + data.activeBin.price;
        poolResult.hidden = false;
        status.textContent = "Meteora SDK successfully loaded this pool from Solana Devnet. Read-only; no transaction created.";
      } catch (error) {
        status.textContent = error && typeof error.message === "string"
          ? error.message
          : "Could not load this Devnet pool.";
      } finally {
        poolButton.disabled = false;
        poolButton.textContent = "Load pool";
      }
    });
  }

  if (positionForm && minBinInput && maxBinInput && strategyInput && quoteButton && quoteResult && quoteCost && quoteDetails) {
    quoteButton.addEventListener("click", async () => {
      if (!verifiedPoolAddress) { status.textContent = "Load and verify a Devnet pool first."; return; }
      const minBinId = Number(minBinInput.value), maxBinId = Number(maxBinInput.value);
      if (!Number.isSafeInteger(minBinId) || !Number.isSafeInteger(maxBinId) || minBinId > maxBinId) {
        status.textContent = "Enter valid minimum and maximum bin IDs.";
        return;
      }
      const quotePoolGeneration = poolLoadGeneration;
      const quoteInputGeneration = positionInputGeneration;
      const quotePoolAddress = verifiedPoolAddress;
      const quoteStrategy = strategyInput.value;
      quoteButton.disabled = true;
      quoteButton.textContent = "Estimating…";
      quoteResult.hidden = true;
      status.textContent = "Estimating position rent and bin-array costs…";
      try {
        const qs = new URLSearchParams({ address: verifiedPoolAddress, minBinId: String(minBinId), maxBinId: String(maxBinId), strategy: strategyInput.value });
        const response = await fetch("/api/openlp/devnet-position-quote?" + qs.toString(), {
          method: "GET", headers: { accept: "application/json" }, cache: "no-store",
          redirect: "error", signal: AbortSignal.timeout(20000)
        });
        const data = await response.json();
        if (quotePoolGeneration !== poolLoadGeneration || quoteInputGeneration !== positionInputGeneration ||
            verifiedPoolAddress !== quotePoolAddress || strategyInput.value !== quoteStrategy ||
            Number(minBinInput.value) !== minBinId || Number(maxBinInput.value) !== maxBinId) {
          throw new Error("Pool or position settings changed during the estimate. Request a fresh estimate.");
        }
        if (!response.ok) throw new Error(data && data.error ? data.error : "Position estimate failed.");
        if (data.cluster !== "devnet" || data.readOnly !== true || data.transactionCreated !== false ||
            data.poolAddress !== quotePoolAddress || data.minBinId !== minBinId || data.maxBinId !== maxBinId ||
            data.strategy !== quoteStrategy || !data.quote) {
          throw new Error("The position estimate did not pass Devnet safety checks.");
        }
        if (!Number.isFinite(Number(data.estimatedRentSol)) || !data.costBreakdownSol ||
            ["positionCreation", "positionReallocation", "bitmapExtension", "binArrays"].some(key => !Number.isFinite(Number(data.costBreakdownSol[key])) || Number(data.costBreakdownSol[key]) < 0)) {
          throw new Error("The rent estimate returned an incomplete cost breakdown.");
        }
        const costs = data.costBreakdownSol;
        quoteCost.textContent = "Estimated rent total: " + Number(data.estimatedRentSol).toFixed(6) + " SOL";
        quoteDetails.textContent = "Position account: " + Number(costs.positionCreation).toFixed(6) +
          " SOL · Position expansion: " + Number(costs.positionReallocation).toFixed(6) +
          " SOL · Bitmap extension: " + Number(costs.bitmapExtension).toFixed(6) +
          " SOL · Bin arrays: " + Number(costs.binArrays).toFixed(6) +
          " SOL. " + data.quote.positionCount + " position(s), " + data.quote.binArraysCount +
          " new bin array(s), " + data.quote.transactionCount + " estimated transaction group(s).";
        quoteResult.hidden = false;
        status.textContent = "Meteora returned a Devnet-only cost estimate. No transaction was built or sent.";
      } catch (error) {
        status.textContent = error && typeof error.message === "string" ? error.message : "Could not estimate LP position costs.";
      } finally { quoteButton.disabled = false; quoteButton.textContent = "Estimate costs"; }
    });
  }

  if (simulateButton && simulationResult && simulationSummary && amountXInput && amountYInput) {
    simulateButton.addEventListener("click", async () => {
      const wallet = window.poolShieldWallet;
      const userAddress = wallet && wallet.getPublicKey();
      const provider = wallet && wallet.getProvider();
      const simulationWalletGeneration = walletVerificationGeneration;
      const simulationPoolGeneration = poolLoadGeneration;
      const simulationInputGeneration = positionInputGeneration;
      const simulationRequest = {
        poolAddress: verifiedPoolAddress,
        amountX: amountXInput.value.trim(),
        amountY: amountYInput.value.trim(),
        minBinId: Number(minBinInput.value),
        maxBinId: Number(maxBinInput.value),
        strategy: strategyInput.value
      };
      if (!verifiedWalletAddress || !userAddress || userAddress !== verifiedWalletAddress) {
        status.textContent = "Connect your wallet and verify it on Devnet before simulating.";
        return;
      }
      if (!verifiedPoolAddress) { status.textContent = "Load a Meteora Devnet pool first."; return; }
      simulateButton.disabled = true;
      simulateButton.textContent = "Simulating…";
      simulationResult.hidden = true;
      pendingPositionSimulation = null;
      status.textContent = "Building and simulating the LP deposit on Devnet…";
      try {
        const response = await fetch("/api/openlp/devnet-position-simulation", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({
            address: simulationRequest.poolAddress,
            userAddress,
            amountX: simulationRequest.amountX,
            amountY: simulationRequest.amountY,
            minBinId: simulationRequest.minBinId,
            maxBinId: simulationRequest.maxBinId,
            strategy: simulationRequest.strategy
          })
        });
        const data = await response.json();
        const currentWallet = window.poolShieldWallet;
        if (simulationWalletGeneration !== walletVerificationGeneration || !currentWallet ||
            currentWallet.getProvider() !== provider || currentWallet.getPublicKey() !== userAddress) {
          throw new Error("Wallet changed during simulation. Verify the current wallet and run the simulation again.");
        }
        if (simulationPoolGeneration !== poolLoadGeneration ||
            simulationInputGeneration !== positionInputGeneration ||
            verifiedPoolAddress !== simulationRequest.poolAddress ||
            amountXInput.value.trim() !== simulationRequest.amountX ||
            amountYInput.value.trim() !== simulationRequest.amountY ||
            Number(minBinInput.value) !== simulationRequest.minBinId ||
            Number(maxBinInput.value) !== simulationRequest.maxBinId ||
            strategyInput.value !== simulationRequest.strategy) {
          throw new Error("Pool or position settings changed during simulation. Run a fresh simulation.");
        }
        if (!response.ok) throw new Error(data && data.error ? data.error : "LP simulation failed.");
        if (data.cluster !== "devnet" || data.simulationPassed !== true ||
            data.transactionSent !== false || data.walletMustApprove !== true ||
            data.poolAddress !== simulationRequest.poolAddress || data.userAddress !== userAddress ||
            data.minBinId !== simulationRequest.minBinId || data.maxBinId !== simulationRequest.maxBinId ||
            data.strategy !== simulationRequest.strategy ||
            typeof data.blockhash !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(data.blockhash) ||
            !Number.isSafeInteger(data.lastValidBlockHeight) || data.lastValidBlockHeight < 0 ||
            typeof data.transactionBase64 !== "string" || data.transactionBase64.length === 0 ||
            data.transactionBase64.length > 1644 ||
            !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.transactionBase64)) {
          throw new Error("The simulation response did not pass the Devnet safety checks.");
        }
        pendingPositionSimulation = data;
        const fee = data.feeLamports === null ? "Fee estimate unavailable" : (data.feeLamports / 1000000000).toFixed(6) + " SOL estimated network fee";
        simulationSummary.textContent = "Pool: " + simulationRequest.poolAddress + " · " + data.strategy +
          " · bins " + data.minBinId + "–" + data.maxBinId +
          " · Token X " + simulationRequest.amountX + " / Token Y " + simulationRequest.amountY +
          " · position " + data.positionAddress + " · " + fee + " · " +
          (data.computeUnitsConsumed === null ? "Compute usage unavailable" : data.computeUnitsConsumed + " compute units") +
          ". Review in wallet is the next stage.";
        simulationResult.hidden = false;
        status.textContent = "Devnet simulation passed. Transaction is prepared, but nothing has been signed or sent.";
      } catch (error) {
        status.textContent = error && typeof error.message === "string" ? error.message : "Could not simulate this LP deposit.";
      } finally { simulateButton.disabled = false; simulateButton.textContent = "Simulate deposit"; }
    });
    [amountXInput, amountYInput, minBinInput, maxBinInput, strategyInput].forEach(input => {
      if (!input) return;
      input.addEventListener("input", () => {
        positionInputGeneration++;
        pendingPositionSimulation = null;
        simulationResult.hidden = true;
        quoteResult.hidden = true;
      });
      input.addEventListener("change", () => {
        positionInputGeneration++;
        pendingPositionSimulation = null;
        simulationResult.hidden = true;
        quoteResult.hidden = true;
      });
    });
  }

  if (window.poolShieldWallet && typeof window.poolShieldWallet.onChange === "function") {
    window.poolShieldWallet.onChange(() => {
      walletVerificationGeneration++;
      verifiedWalletAddress = null;
      pendingPositionSimulation = null;
      simulationResult.hidden = true;
      metrics.hidden = true;
      status.textContent = "Wallet state changed. Verify the Devnet connection again.";
    });
  }
})();