"use strict";

const BASE_URL = "https://dlmm.datapi.meteora.ag";
const DEFAULT_TIMEOUT_MS = 8000;
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;\n\nclass InputValidationError extends Error {\n  constructor(message) { super(message); this.name = "InputValidationError"; }\n}

function boundedInteger(value, name, min, max, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new InputValidationError(name + " must be an integer between " + min + " and " + max + ".");
  }
  return n;
}

function optionalText(value, name, maxLength) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > maxLength || /[\u0000-\u001f]/.test(value)) {
    throw new InputValidationError(name + " is invalid.");
  }
  return value;
}

function validateAddress(address) {
  if (typeof address !== "string" || !ADDRESS_RE.test(address)) {
    throw new InputValidationError("A valid Solana pool address is required.");
  }
  return address;
}

async function requestJson(path, options = {}) {
  const fetchImpl = options.fetchImpl || global.fetch;
  if (typeof fetchImpl !== "function") throw new Error("Fetch is not available in this runtime.");
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const response = await fetchImpl(BASE_URL + path, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error"
  });
  if (!response || !response.ok) {
    const status = response && Number.isInteger(response.status) ? response.status : 0;
    const error = new Error("Meteora Data API request failed" + (status ? " (" + status + ")." : "."));
    error.status = status;
    throw error;
  }
  let body;
  try { body = await response.json(); }
  catch { throw new Error("Meteora Data API returned invalid JSON."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Meteora Data API returned an unexpected response.");
  }
  return body;
}

async function listPools(params = {}, options = {}) {
  const page = boundedInteger(params.page, "page", 1, 100000, 1);
  const pageSize = boundedInteger(params.pageSize, "pageSize", 1, 1000, 20);
  const query = optionalText(params.query, "query", 120);
  const sortBy = optionalText(params.sortBy, "sortBy", 80);
  const filterBy = optionalText(params.filterBy, "filterBy", 300);

  const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (query) qs.set("query", query);
  if (sortBy) qs.set("sort_by", sortBy);
  if (filterBy) qs.set("filter_by", filterBy);

  const body = await requestJson("/pools?" + qs.toString(), options);
  if (!Array.isArray(body.data)) throw new Error("Meteora pool list response is missing its data array.");
  return {
    data: body.data,
    total: Number.isFinite(body.total) ? body.total : null,
    currentPage: Number.isInteger(body.current_page) ? body.current_page : page,
    pageSize: Number.isInteger(body.page_size) ? body.page_size : pageSize,
    source: "meteora_dlmm_data_api",
    observedAt: new Date().toISOString()
  };
}

async function getPool(address, options = {}) {
  validateAddress(address);
  const body = await requestJson("/pools/" + encodeURIComponent(address), options);
  // The API currently returns a pool object. Some deployments may wrap it.
  const pool = body.data && !Array.isArray(body.data) ? body.data : body;
  if (!pool || typeof pool !== "object" || Array.isArray(pool)) {
    throw new Error("Meteora pool detail response is invalid.");
  }
  return {
    data: pool,
    source: "meteora_dlmm_data_api",
    observedAt: new Date().toISOString()
  };
}



async function getProtocolMetrics(options = {}) {
  const body = await requestJson("/stats/protocol_metrics", options);
  return { data: body.data === undefined ? body : body.data, source: "meteora_dlmm_data_api", observedAt: new Date().toISOString() };
}

async function listPoolGroups(params = {}, options = {}) {
  const page = boundedInteger(params.page, "page", 1, 100000, 1);
  const pageSize = boundedInteger(params.pageSize, "pageSize", 1, 100, 20);
  const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  const body = await requestJson("/pools/groups?" + qs.toString(), options);
  if (!Array.isArray(body.data)) throw new Error("Meteora pool-group response is missing its data array.");
  return { data: body.data, total: Number.isFinite(body.total) ? body.total : null, currentPage: Number.isInteger(body.current_page) ? body.current_page : page, pageSize: Number.isInteger(body.page_size) ? body.page_size : pageSize, source: "meteora_dlmm_data_api", observedAt: new Date().toISOString() };
}

async function getPoolGroup(lexicalOrderMints, options = {}) {
  if (typeof lexicalOrderMints !== "string" || lexicalOrderMints.length > 100 || !/^[1-9A-HJ-NP-Za-km-z]{32,44}_[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(lexicalOrderMints)) {
    throw new InputValidationError("A valid lexical-order token pair is required.");
  }
  const body = await requestJson("/pools/groups/" + encodeURIComponent(lexicalOrderMints), options);
  return { data: body.data === undefined ? body : body.data, source: "meteora_dlmm_data_api", observedAt: new Date().toISOString() };
}

async function getPoolHistory(address, kind, params = {}, options = {}) {
  validateAddress(address);
  if (kind !== "ohlcv" && kind !== "volume/history") {
    throw new InputValidationError("Unsupported pool history resource.");
  }
  // Pass only explicitly supported scalar query parameters; do not forward req.query wholesale.
  const allowed = ["resolution", "from", "to", "limit", "type"];
  const qs = new URLSearchParams();
  for (const key of allowed) {
    const value = params[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string" && typeof value !== "number") {
      throw new InputValidationError("Invalid " + key + " parameter.");
    }
    const text = String(value);
    if (text.length > 40 || !/^[A-Za-z0-9_.:-]+$/.test(text)) {
      throw new InputValidationError("Invalid " + key + " parameter.");
    }
    qs.set(key, text);
  }
  const suffix = "/pools/" + encodeURIComponent(address) + "/" + kind;
  const body = await requestJson(suffix + (qs.size ? "?" + qs.toString() : ""), options);
  return { data: body.data === undefined ? body : body.data, source: "meteora_dlmm_data_api", observedAt: new Date().toISOString() };
}

module.exports = { listPools, getPool, getPoolHistory, listPoolGroups, getPoolGroup, getProtocolMetrics, validateAddress, InputValidationError, BASE_URL };
