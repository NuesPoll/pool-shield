"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function collectJavaScript(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...collectJavaScript(fullPath));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(fullPath);
  }
  return files;
}

test("every admin API route has an explicit server-side authorization boundary", () => {
  const apiRoot = path.join(__dirname, "..", "api");
  const routes = collectJavaScript(apiRoot);
  assert.ok(routes.length > 0, "admin API route inventory must not be empty");
  for (const route of routes) {
    const source = fs.readFileSync(route, "utf8");
    assert.match(
      source,
      /createAdminGuard|authorizeAdmin/,
      path.relative(apiRoot, route) + " must enforce the trusted admin authorization layer"
    );
  }
});
