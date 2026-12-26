"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PERMISSIONS } = require("../lib/admin/authorization");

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
    const relative = path.relative(apiRoot, route).split(path.sep).join("/");
    const source = fs.readFileSync(route, "utf8");

    // Public bootstrap config is needed before a user can authenticate. It may
    // expose only the fixed Supabase project URL and publishable client key.
    if (relative === "config.js") {
      assert.match(source, /req\.method !== "GET"/, "config.js must be GET-only");
      assert.match(source, /ADMIN_SUPABASE_PUBLISHABLE_KEY/, "config.js must expose only a publishable key");
      assert.match(source, /chmcffyffulijnsgcnzd\.supabase\.co/, "config.js must pin the trusted Supabase origin");
      assert.doesNotMatch(source, /service_role|secret_key|ADMIN_DATABASE_URL/i, "config.js must never expose server secrets");
      continue;
    }

    assert.match(
      source,
      /createAdminGuard|authorizeAdmin/,
      relative + " must enforce the trusted admin authorization layer"
    );
    assert.match(source, /req\.method !== "GET"/, relative + " must remain read-only until a separately reviewed mutation route exists");

    const permissionMatch = source.match(/(?:requirePermission|authorizeAdmin)\([\s\S]{0,160}?["']([a-z]+:[a-z]+)["']/);
    assert.ok(permissionMatch, relative + " must declare an explicit permission");
    assert.ok(PERMISSIONS.includes(permissionMatch[1]), relative + " must use a registered permission");
  }
});

test("shared admin security modules remain byte-for-byte synchronized", () => {
  const rootModules = path.join(__dirname, "..", "..", "lib", "admin");
  const adminModules = path.join(__dirname, "..", "lib", "admin");
  for (const filename of ["oidc.js", "authorization.js", "route-guard.js"]) {
    const rootSource = fs.readFileSync(path.join(rootModules, filename), "utf8");
    const adminSource = fs.readFileSync(path.join(adminModules, filename), "utf8");
    assert.equal(adminSource, rootSource, filename + " must not drift between public and admin bundles");
  }
});
