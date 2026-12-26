"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const state = { page: 1, pageSize: 20, query: "", sortBy: "volume", loading: false, requestId: 0, binWindow: "" };
  const WATCH_KEY = "pool-shield:personal-watchlist:v1";
  const readWatchlist = () => {
    try {
      const value = JSON.parse(localStorage.getItem(WATCH_KEY) || "[]");
      if (!Array.isArray(value)) return [];
      return value
        .filter(item => item && typeof item.address === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(item.address))
        .slice(0, 50)
        .map(item => ({
          address: item.address,
          name: typeof item.name === "string" ? item.name.slice(0, 100) : "Meteora DLMM pool",
          symbol: typeof item.symbol === "string" ? item.symbol.slice(0, 40) : ""
        }));
    } catch { return []; }
  };
  let watchlist = readWatchlist();
  function saveWatchlist() {
    try {
      localStorage.setItem(WATCH_KEY, JSON.stringify(watchlist.slice(0, 50)));
      return true;
    } catch { return false; }
  }
  function renderWatchlist() {
    const root = $("lp-watchlist-items");
    if (!root) return;
    root.replaceChildren();
    $("lp-watchlist-count").textContent = watchlist.length + " SAVED";
    if (!watchlist.length) {
      root.append(el("p", "No saved pools yet. Save a pool to keep it close.", "muted"));
      return;
    }
    for (const item of watchlist) {
      const row = el("div", null, "lp-watch-item");
      const info = el("div");
      info.append(el("strong", item.name || "Meteora DLMM pool"));
      info.append(el("small", short(item.address) + (item.symbol ? " · " + item.symbol : "")));
      const actions = el("div", null, "lp-watch-actions");
      const explorer = el("a", "Open explorer", "lp-watch-open");
      explorer.href = "https://solscan.io/account/" + encodeURIComponent(item.address);
      explorer.target = "_blank";
      explorer.rel = "noopener noreferrer";
      explorer.setAttribute("aria-label", "Open " + (item.name || "pool") + " on Solscan in a new tab");
      const copy = el("button", "Copy address", "lp-watch-remove");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw new Error("Clipboard unavailable");
          await navigator.clipboard.writeText(item.address);
          $("status").textContent = "Pool address copied.";
        } catch {
          $("status").textContent = "Copy is unavailable in this browser. Open the explorer to copy the address.";
        }
      });
      const remove = el("button", "Remove", "lp-watch-remove");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove " + (item.name || "pool") + " from watchlist");
      remove.addEventListener("click", () => {
        watchlist = watchlist.filter(saved => saved.address !== item.address);
        if (!saveWatchlist()) {
          $("status").textContent = "Browser storage is unavailable. The watchlist change may not persist.";
        }
        renderWatchlist();
        updateWatchButtons();
      });
      actions.append(copy, explorer, remove);
      row.append(info, actions);
      root.append(row);
    }
  }
  function isWatched(address) {
    return watchlist.some(item => item.address === address);
  }
  function updateWatchButtons() {
    document.querySelectorAll("[data-watch-address]").forEach(button => {
      const saved = isWatched(button.dataset.watchAddress);
      button.textContent = saved ? "Saved" : "Save pool";
      button.setAttribute("aria-pressed", String(saved));
    });
  }
  function toggleWatch(pool) {
    const address = String(pool.address || "");
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return;
    if (isWatched(address)) {
      watchlist = watchlist.filter(item => item.address !== address);
    } else {
      if (watchlist.length >= 50) {
        $("status").textContent = "Watchlist limit reached (50 pools). Remove one before saving another.";
        return;
      }
      watchlist.push({ address, name: String(pool.name || "Meteora DLMM pool").slice(0, 100), symbol: String(pool.symbol || "").slice(0, 40) });
    }
    if (!saveWatchlist()) {
      $("status").textContent = "Browser storage is unavailable. Your watchlist change could not be saved.";
      watchlist = readWatchlist();
    }
    renderWatchlist();
    updateWatchButtons();
  }
  const fmt = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return "—";
    return new Intl.NumberFormat("en-US", {
      notation: n >= 10000 ? "compact" : "standard",
      maximumFractionDigits: n >= 10000 ? 2 : 3
    }).format(n);
  };
  const fmtUsd = (value) => {
    if (value === null || value === undefined || value === "") return "—";
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return "—";
    return new Intl.NumberFormat("en-US", {
      style: "currency", currency: "USD",
      notation: n >= 10000 ? "compact" : "standard",
      maximumFractionDigits: n >= 10000 ? 2 : (n < 1 ? 4 : 2)
    }).format(n);
  };
  const first = (obj, keys) => {
    for (const key of keys) {
      const value = obj && obj[key];
      if (value !== undefined && value !== null && value !== "") return value;
    }
    return null;
  };
  const metricValue = (value, window = "24h") => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return first(value, [window]);
    }
    return value;
  };
  const short = (s) => typeof s === "string" && s.length > 14 ? s.slice(0,6) + "…" + s.slice(-5) : (s || "Unknown");
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (cls) node.className = cls;
    return node;
  };
  async function readJsonResponse(response, serviceName) {
    const contentType = response.headers.get("content-type") || "";
    const body = await response.text();
    let payload = null;
    if (body) {
      try {
        payload = JSON.parse(body);
      } catch {
        const status = response.status || "unknown";
        if (!response.ok) {
          throw new Error(serviceName + " is unavailable (HTTP " + status + "). The server did not return its expected JSON response. Please retry shortly.");
        }
        throw new Error(serviceName + " returned an unreadable response. Please retry shortly.");
      }
    }
    if (!response.ok) {
      const message = payload && typeof payload.error === "string" ? payload.error : "";
      throw new Error(message || serviceName + " is temporarily unavailable (HTTP " + response.status + "). Please retry shortly.");
    }
    if (!contentType.toLowerCase().includes("application/json") || !payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error(serviceName + " returned an unexpected response. Please retry shortly.");
    }
    return payload;
  }
  function render(items, responseTime) {
    const root = $("results");
    root.replaceChildren();
    $("count").textContent = fmt(items.length);
    if (!items.length) {
      root.append(el("div", "No pools matched this query. Try a different search.", "lp-notice"));
      return;
    }
    for (const raw of items) {
      const p = raw && typeof raw === "object" ? raw : {};
      const address = first(p, ["address", "pool_address", "public_key", "poolAddress"]);
      const name = first(p, ["name", "pool_name", "pair_name", "token_pair"]) || "Meteora DLMM pool";
      const symbol = first(p, ["symbol", "pair_symbol"]);
      const liquidity = first(p, ["liquidity", "liquidity_usd", "liquidityUsd", "tvl", "tvl_usd"]);
      const volume = metricValue(first(p, ["volume_24h", "volume24h", "volume", "trade_volume_24h"]));
      const fees = metricValue(first(p, ["fee_24h", "fees_24h", "fees24h", "fee_volume_24h", "fees"]));
      const available = [liquidity, volume, fees].filter(value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0).length;
      const card = el("article", null, "pool lp-pool-card");
      const head = el("div", null, "pool-head");
      const info = el("div", null, "lp-pool-identity");
      info.append(el("div", name + (symbol ? " · " + symbol : ""), "pair"));
      info.append(el("div", address ? short(String(address)) : "Pool address not provided", "address"));
      const coverage = el("span", available + "/3 metrics", "chip lp-coverage");
      coverage.setAttribute("aria-label", available + " of 3 market metrics available");
      head.append(info, coverage);

      const stats = el("div", null, "stats lp-pool-stats");
      for (const [key, label, value] of [
        ["liquidity", "Liquidity", liquidity],
        ["volume", "24h volume", volume],
        ["fees", "24h fees", fees]
      ]) {
        const cell = el("div", null, "lp-metric lp-metric-" + key);
        cell.append(el("small", label), el("b", fmtUsd(value)));
        if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) || Number(value) < 0) {
          cell.setAttribute("data-availability", "unavailable");
        }
        stats.append(cell);
      }
      const validLiquidity = liquidity !== null && liquidity !== undefined && liquidity !== "" && Number.isFinite(Number(liquidity)) && Number(liquidity) > 0;
      const validFees = fees !== null && fees !== undefined && fees !== "" && Number.isFinite(Number(fees)) && Number(fees) >= 0;
      const feeRatio = validLiquidity && validFees ? Number(fees) / Number(liquidity) * 100 : null;
      const ratioCell = el("div", null, "lp-metric lp-metric-fee-ratio");
      ratioCell.append(el("small", "24h fees / liquidity"), el("b", feeRatio === null ? "—" : feeRatio.toFixed(3) + "%"));
      if (feeRatio === null || !Number.isFinite(feeRatio)) ratioCell.setAttribute("data-availability", "unavailable");
      stats.append(ratioCell);

      const context = el("div", null, "lp-risk-context");
      const contextHead = el("div", null, "lp-context-heading");
      contextHead.append(el("strong", "Risk assessment"), el("span", "Not assessed"));
      context.append(contextHead, el("p", "The 24h fee-to-liquidity figure is a simple historical snapshot ratio, not APR, yield or expected return. The fetch time is not a verified timestamp for each metric. These metrics do not establish token safety, liquidity-lock status or impermanent-loss exposure."));
      
      const foot = el("div", null, "pool-foot");
      const receivedAt = Date.parse(responseTime || "");
      const fetched = el("span", Number.isFinite(receivedAt) ? "Fetched from Meteora · " + new Date(receivedAt).toLocaleTimeString() : "Fetch time unavailable");
      fetched.title = "This is when Pool Shield received the API response, not a verified timestamp for each underlying market metric.";
      foot.append(fetched);
      if (address && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(address))) {
        const link = el("a", "View on Solscan ↗");
        link.href = "https://solscan.io/account/" + encodeURIComponent(address);
        link.target = "_blank"; link.rel = "noopener noreferrer"; foot.append(link);
      } else foot.append(el("span", "Explorer link unavailable"));

      const watch = el("button", isWatched(String(address || "")) ? "Saved" : "Save pool");
      watch.type = "button";
      watch.className = "lp-watch-save";
      watch.dataset.watchAddress = String(address || "");
      watch.setAttribute("aria-pressed", String(isWatched(String(address || ""))));
      watch.disabled = !address || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(address));
      watch.addEventListener("click", () => toggleWatch({ address, name, symbol }));
      const actions = el("div", null, "bin-controls");
      actions.append(watch);
      const inspect = el("button", "Inspect active bins");
      inspect.type = "button";
      inspect.disabled = !address || !state.binWindow;
      const binResult = el("section", null, "bin-result");
      binResult.hidden = true;
      binResult.setAttribute("aria-live", "polite");
      inspect.addEventListener("click", () => inspectBins(String(address), binResult, inspect));
      actions.append(inspect);
      card.append(head, stats, context, foot, actions, binResult);
      root.append(card);
    }
  }
  async function inspectBins(address, root, button) {
    if (!state.binWindow) {
      root.hidden = false;
      root.replaceChildren(el("p", "Choose a bin window above first.", "notice"));
      return;
    }
    button.disabled = true;
    button.textContent = "Reading on-chain bins…";
    root.hidden = false;
    root.replaceChildren(el("p", "Requesting a read-only active-bin snapshot…", "notice"));
    let completed = false;
    try {
      const count = Number(state.binWindow);
      const params = new URLSearchParams({ address, leftBins: String(count), rightBins: String(count) });
      const response = await fetch("/api/openlp/bin-window?" + params.toString(), {
        headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin"
      });
      const payload = await readJsonResponse(response, "Active-bin data service");
      if (!payload || !Array.isArray(payload.bins) || payload.bins.length === 0) throw new Error("The provider returned no bin observations.");
      completed = true;
      const heading = el("div", "Active bin " + payload.activeBinId + " · " + payload.observedBinCount + " bins observed");
      const warning = el("p", payload.coverage && payload.coverage.warning ? payload.coverage.warning : "Incomplete bin coverage.", "bin-warning");
      const rows = el("div");
      for (const bin of (Array.isArray(payload.bins) ? payload.bins : [])) {
        const row = el("div", null, "bin-row");
        row.append(el("span", "Bin " + bin.binId), el("span", "X " + String(bin.xAmountRaw)),
          el("span", "Y " + String(bin.yAmountRaw)),
          el("span", bin.pricePerToken ? "Price " + bin.pricePerToken : "Price unavailable"));
        rows.append(row);
      }
      root.replaceChildren(heading, warning, rows, el("p", "Raw token units only. USD valuation is withheld until fresh, timestamped token prices are supplied.", "bin-note"));
      const observedAt = Date.parse(payload.observedAt || "");
      $("status").textContent = Number.isFinite(observedAt) ? "On-chain bin snapshot · " + new Date(observedAt).toLocaleTimeString() : "On-chain bin snapshot · timestamp unavailable";
    } catch (error) {
      root.replaceChildren(el("p", error.message || "Unable to inspect bin data.", "notice error"));
    } finally {
      button.disabled = false;
      button.textContent = completed ? "Refresh active-bin snapshot" : "Retry active-bin inspection";
    }
  }
  async function load() {
    if (state.loading) return;
    state.loading = true;
    const requestId = ++state.requestId;
    for (const id of ["search", "query", "sort", "pageSize", "binWindow", "prev", "next"]) $(id).disabled = true;
    $("status").textContent = "Fetching public data…";
    $("results").replaceChildren(el("div", "Loading pool data…", "panel notice"));
    const params = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize), sortBy: state.sortBy });
    if (state.query) params.set("query", state.query);
    try {
      const response = await fetch("/api/openlp/pools?" + params.toString(), { headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin" });
      const payload = await readJsonResponse(response, "Pool data service");
      if (requestId !== state.requestId) return;
      const data = Array.isArray(payload.data) ? payload.data : [];
      render(data, payload.observedAt);
      const responseTime = Date.parse(payload.observedAt || "");
      $("status").textContent = Number.isFinite(responseTime)
        ? "Source: Meteora · response " + new Date(responseTime).toLocaleTimeString()
        : "Source: Meteora · response time unavailable";
      $("pageLabel").textContent = "Page " + state.page;
      $("prev").disabled = state.page <= 1;
      $("next").disabled = Number.isFinite(payload.total)
        ? state.page * state.pageSize >= payload.total
        : data.length < state.pageSize;
    } catch (error) {
      if (requestId !== state.requestId) return;
      $("results").replaceChildren(el("div", error.message || "Unable to load pool data.", "panel notice error"));
      $("status").textContent = "Data unavailable";
      $("count").textContent = "—";
      $("prev").disabled = state.page <= 1;
      $("next").disabled = true;
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        $("search").disabled = false;
        $("query").disabled = false;
        $("sort").disabled = false;
        $("pageSize").disabled = false;
        $("binWindow").disabled = false;
      }
    }
  }
  $("filters").addEventListener("submit", (event) => {
    event.preventDefault();
    if (state.loading) return;
    state.query = $("query").value.trim().slice(0, 120);
    state.sortBy = $("sort").value;
    state.pageSize = Number($("pageSize").value);
    state.binWindow = $("binWindow").value;
    state.page = 1; load();
  });
  $("prev").addEventListener("click", () => { if (!state.loading && state.page > 1) { state.page--; load(); } });
  $("next").addEventListener("click", () => { if (!state.loading && !$("next").disabled) { state.page++; load(); } });
  renderWatchlist();
  window.addEventListener("storage", event => {
    if (event.key !== WATCH_KEY && event.key !== null) return;
    watchlist = readWatchlist();
    renderWatchlist();
    updateWatchButtons();
  });
  let initialized = false;
  function init() {
    if (initialized) return;
    initialized = true;
    load();
  }
  if ($("lp-panel")) {
    document.addEventListener("pool-shield:view", (event) => {
      if (event.detail && event.detail.view === "lp") init();
    });
  } else {
    init();
  }
})();