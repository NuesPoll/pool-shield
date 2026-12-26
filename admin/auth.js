"use strict";
(() => {
  const gate = document.getElementById("auth-gate");
  const app = document.querySelector(".app-shell");
  const form = document.getElementById("admin-login-form");
  const emailInput = document.getElementById("admin-email");
  const passwordInput = document.getElementById("admin-password");
  const codeInput = document.getElementById("admin-totp-code");
  const status = document.getElementById("auth-status");
  const submit = document.getElementById("auth-submit");
  const signOutButtons = [document.getElementById("admin-signout"), document.getElementById("admin-signout-pending")].filter(Boolean);
  const qr = document.getElementById("mfa-qr");
  const secret = document.getElementById("mfa-secret");
  const factorPanel = document.getElementById("mfa-enrollment");
  const verifyPanel = document.getElementById("mfa-verification");
  const configPromise = fetch("/api/config", { cache: "no-store", credentials: "same-origin" })
    .then(async response => {
      if (!response.ok) throw new Error("Admin sign-in configuration is unavailable.");
      const config = await response.json();
      if (!config.supabaseUrl || !config.publishableKey) throw new Error("Admin sign-in is not configured.");
      return config;
    });

  let config = null;
  let accessToken = null;
  let refreshToken = null;
  let pendingFactorId = null;
  let pendingChallengeId = null;
  let busy = false;

  function message(text, kind) {
    status.textContent = text || "";
    status.dataset.kind = kind || "info";
    status.hidden = !text;
  }

  function setBusy(value, label) {
    busy = value;
    submit.disabled = value;
    submit.textContent = value ? (label || "Please wait…") : "Continue securely";
  }

  async function authRequest(path, options = {}) {
    const headers = {
      apikey: config.publishableKey,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: "Bearer " + accessToken } : {}),
      ...(options.headers || {})
    };
    const response = await fetch(config.supabaseUrl + "/auth/v1" + path, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); }
      catch { throw new Error("Identity service returned an unreadable response."); }
    }
    if (!response.ok) {
      const detail = data && (data.msg || data.message || data.error_description || data.error);
      throw new Error(typeof detail === "string" ? detail : "Identity verification failed. Please try again.");
    }
    return data || {};
  }

  function acceptSession(data) {
    if (!data || typeof data.access_token !== "string" || typeof data.refresh_token !== "string") {
      throw new Error("Identity service did not return a complete session.");
    }
    accessToken = data.access_token;
    refreshToken = data.refresh_token;
  }

  async function refreshAccessToken() {
    if (!refreshToken) throw new Error("Your sign-in session has expired. Please sign in again.");
    const response = await fetch(config.supabaseUrl + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: config.publishableKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Your sign-in session has expired. Please sign in again.");
    acceptSession(data);
    return data;
  }

  async function finishAuthentication(user) {
    const assurance = user && user.app_metadata ? user.app_metadata : {};
    const roles = Array.isArray(assurance.roles) ? assurance.roles : [];
    if (!roles.length || assurance.account_status !== "active") {
      factorPanel.hidden = true;
      verifyPanel.hidden = true;
      form.hidden = true;
      document.getElementById("auth-complete").hidden = false;
      message("Multi-factor authentication is complete. Administrative access is pending trusted role provisioning. No privileged controls are available yet.", "success");
      return;
    }

    const response = await fetch("/api/session", {
      headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin"
    });
    if (!response.ok) {
      throw new Error(response.status === 403
        ? "Your account is not authorized for this control plane."
        : "The admin session could not be verified. Please sign in again.");
    }
    const session = await response.json();
    if (!session.authenticated || !session.mfaVerified) {
      throw new Error("A verified multi-factor session is required for administrative access.");
    }
    gate.hidden = true;
    app.hidden = false;
    document.getElementById("admin-identity").textContent = session.subject;
    document.getElementById("admin-role").textContent = session.roles.join(", ");
    window.poolShieldAdminApi = async (path, options = {}) => {
      if (typeof path !== "string" || (options.method && options.method !== "GET") || !accessToken) {
        throw new Error("This admin API operation is not permitted.");
      }
      const target = new URL(path, window.location.origin);
      const allowedPaths = new Set(["/api/audit", "/api/pools"]);
      if (target.origin !== window.location.origin || !allowedPaths.has(target.pathname) || target.hash ||
          (target.pathname === "/api/pools" && target.search) ||
          (target.pathname === "/api/audit" &&
            ([...target.searchParams.keys()].some(key => !["limit", "before"].includes(key)) ||
             ["limit", "before"].some(key => target.searchParams.getAll(key).length > 1)))) {
        throw new Error("This admin API operation is not permitted.");
      }
      const request = () => fetch(target.pathname + target.search, {
        method: "GET",
        headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error"
      });
      let response = await request();
      if (response.status === 401 && refreshToken) {
        try {
          await refreshAccessToken();
          response = await request();
        } catch {
          accessToken = null;
          refreshToken = null;
          delete window.poolShieldAdminApi;
          throw new Error("Your admin session expired. Sign in again to continue.");
        }
      }
      return response;
    };
    window.dispatchEvent(new CustomEvent("poolshield:admin-authenticated"));
  }

  function lockPasswordStep() {
    emailInput.required = false;
    passwordInput.required = false;
    emailInput.disabled = true;
    passwordInput.disabled = true;
  }

  async function startMfa(user) {
    const factors = await authRequest("/factors");
    const verified = Array.isArray(factors.totp)
      ? factors.totp.find(item => item.status === "verified")
      : null;
    if (verified) {
      pendingFactorId = verified.id;
      factorPanel.hidden = true;
      verifyPanel.hidden = false;
      message("Enter the current six-digit code from your authenticator app.", "info");
      submit.textContent = "Verify authenticator";
      submit.disabled = false;
      return;
    }

    const enrollment = await authRequest("/factors", {
      method: "POST",
      body: { factor_type: "totp", friendly_name: "Pool Shield Admin" }
    });
    if (!enrollment.id || !enrollment.totp || !enrollment.totp.qr_code) {
      throw new Error("The authenticator enrollment could not be started.");
    }
    pendingFactorId = enrollment.id;
    qr.src = enrollment.totp.qr_code;
    qr.alt = "Authenticator enrollment QR code";
    secret.textContent = enrollment.totp.secret || "";
    factorPanel.hidden = false;
    verifyPanel.hidden = false;
    message("Scan this QR code with an authenticator app, then enter the six-digit code to activate MFA.", "info");
    submit.textContent = "Activate MFA";
    submit.disabled = false;
  }

  async function verifyMfa(code) {
    if (!pendingFactorId) throw new Error("No authenticator challenge is active.");
    if (!/^\d{6,8}$/.test(code)) throw new Error("Enter the current verification code.");
    const challenge = await authRequest("/factors/" + encodeURIComponent(pendingFactorId) + "/challenge", {
      method: "POST", body: {}
    });
    pendingChallengeId = challenge.id;
    if (!pendingChallengeId) throw new Error("Could not create an authenticator challenge.");
    const result = await authRequest("/factors/" + encodeURIComponent(pendingFactorId) + "/verify", {
      method: "POST",
      body: { challenge_id: pendingChallengeId, code }
    });
    acceptSession(result);
    await finishAuthentication(result.user || {});
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true, verifyPanel.hidden ? "Signing in…" : "Verifying…");
    message("", "info");
    try {
      config = config || await configPromise;
      if (!accessToken) {
        const email = emailInput.value.trim().toLowerCase();
        const password = passwordInput.value;
        if (!email || !password) throw new Error("Enter your administrator email and password.");
        const result = await authRequest("/token?grant_type=password", {
          method: "POST", body: { email, password }
        });
        acceptSession(result);
        passwordInput.value = "";
        lockPasswordStep();
        await startMfa(result.user || {});
        if (verifyPanel.hidden) await finishAuthentication(result.user || {});
      } else {
        await verifyMfa(codeInput.value.trim());
        codeInput.value = "";
      }
    } catch (error) {
      message(error && error.message ? error.message : "Sign-in could not be completed.", "error");
    } finally {
      setBusy(false);
      if (!factorPanel.hidden || !verifyPanel.hidden) {
        submit.textContent = factorPanel.hidden ? "Verify authenticator" : "Activate MFA";
      }
    }
  });

  async function performSignOut() {
    try {
      if (accessToken) await authRequest("/logout", { method: "POST", body: {} });
    } catch { /* Local credentials are cleared even if remote revocation is unavailable. */ }
    accessToken = null;
    refreshToken = null;
    pendingFactorId = null;
    pendingChallengeId = null;
    delete window.poolShieldAdminApi;
    qr.removeAttribute("src");
    secret.textContent = "";
    app.hidden = true;
    gate.hidden = false;
    document.getElementById("auth-complete").hidden = true;
    form.hidden = false;
    factorPanel.hidden = true;
    verifyPanel.hidden = true;
    emailInput.value = "";
    passwordInput.value = "";
    codeInput.value = "";
    emailInput.disabled = false;
    passwordInput.disabled = false;
    emailInput.required = true;
    passwordInput.required = true;
    message("You have been signed out.", "success");
  }
  for (const button of signOutButtons) button.addEventListener("click", performSignOut);

  async function boot() {
    try {
      config = await configPromise;
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      if (hash.get("access_token") && hash.get("refresh_token")) {
        accessToken = hash.get("access_token");
        refreshToken = hash.get("refresh_token");
        lockPasswordStep();
        window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        const userResponse = await fetch(config.supabaseUrl + "/auth/v1/user", {
          headers: { apikey: config.publishableKey, Authorization: "Bearer " + accessToken },
          cache: "no-store", credentials: "omit"
        });
        if (!userResponse.ok) throw new Error("Invitation session could not be verified. Please sign in with your password.");
        const user = await userResponse.json();
        await startMfa(user);
      }
    } catch (error) {
      message(error.message || "Admin sign-in is unavailable.", "error");
    }
  }

  app.hidden = true;
  boot();
})();
