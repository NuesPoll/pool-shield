// Local server: node server.js -> http://localhost:3000 (Node 22.x)
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const scanHandler = require("./api/scan");
const openLpPoolsHandler = require("./api/openlp/pools");
const openLpBinWindowHandler = require("./api/openlp/bin-window");
const devnetPoolHandler = require("./api/openlp/devnet-pool");
const devnetPositionQuoteHandler = require("./api/openlp/devnet-position-quote");
const devnetPositionSimulationHandler = require("./api/openlp/devnet-position-simulation");

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };
const root = path.resolve(__dirname, "public");

function parseQuery(searchParams) {
  const query = Object.create(null);
  for (const [key, value] of searchParams) {
    if (Object.prototype.hasOwnProperty.call(query, key)) {
      query[key] = Array.isArray(query[key]) ? [...query[key], value] : [query[key], value];
    } else {
      query[key] = value;
    }
  }
  return query;
}

function attachResponseHelpers(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (value) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(value));
    return res;
  };
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, "http://localhost"); }
  catch { res.statusCode = 400; return res.end("Bad request"); }

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  if (url.pathname === "/api/openlp/devnet-position-simulation") {
    attachResponseHelpers(res);
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method not allowed." });
    }
    let rawBody = "";
    let tooLarge = false;
    req.on("data", chunk => {
      rawBody += chunk.toString("utf8");
      if (rawBody.length > 12000) tooLarge = true;
    });
    req.on("end", () => {
      if (tooLarge) return res.status(413).json({ error: "Request body is too large." });
      try { req.body = JSON.parse(rawBody || "{}"); }
      catch { return res.status(400).json({ error: "A valid JSON request body is required." }); }
      return devnetPositionSimulationHandler(req, res);
    });
    return;
  }

  if (url.pathname === "/api/scan" || url.pathname === "/api/openlp/pools" || url.pathname === "/api/openlp/bin-window" || url.pathname === "/api/openlp/devnet-pool" || url.pathname === "/api/openlp/devnet-position-quote") {
    req.query = parseQuery(url.searchParams);
    attachResponseHelpers(res);
    const handler = url.pathname === "/api/scan" ? scanHandler : (url.pathname === "/api/openlp/pools" ? openLpPoolsHandler : (url.pathname === "/api/openlp/bin-window" ? openLpBinWindowHandler : (url.pathname === "/api/openlp/devnet-pool" ? devnetPoolHandler : devnetPositionQuoteHandler)));
    return handler(req, res);
  }

  let decodedPath;
  try { decodedPath = decodeURIComponent(url.pathname); }
  catch { res.statusCode = 400; return res.end("Bad request"); }
  let filePath = path.resolve(root, "." + decodedPath);
  if (url.pathname === "/") filePath = path.join(root, "index.html");
  if (!filePath.startsWith(root + path.sep) || !fs.existsSync(filePath)) {
    res.statusCode = 404;
    return res.end("Not found");
  }
  let stat;
  try { stat = fs.statSync(filePath); } catch { res.statusCode = 404; return res.end("Not found"); }
  if (!stat.isFile()) { res.statusCode = 404; return res.end("Not found"); }

  res.setHeader("Content-Type", types[path.extname(filePath).toLowerCase()] || "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  fs.createReadStream(filePath).on("error", () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  }).pipe(res);
});

server.listen(Number(process.env.PORT) || 3000, () => {
  console.log("Pool Shield running on port " + (Number(process.env.PORT) || 3000));
});
