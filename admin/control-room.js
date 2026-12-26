"use strict";
(() => {
  const refresh = document.getElementById("refresh-status");
  const refreshed = document.getElementById("last-refreshed");
  const title = document.getElementById("page-title");
  const links = Array.from(document.querySelectorAll(".nav-link"));
  const sections = links.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  const auditBody = document.getElementById("audit-events");
  const auditStatus = document.getElementById("audit-status");
  const auditCount = document.getElementById("audit-count");
  const auditMore = document.getElementById("audit-load-more");
  let auditCursor = null;
  let auditTotal = 0;
  let auditBusy = false;

  if (refreshed) refreshed.textContent = "Control interface loaded " + new Date().toLocaleString() + " · operational data refreshes independently";

  if (refresh) {
    refresh.addEventListener("click", () => {
      refresh.disabled = true;
      refresh.setAttribute("aria-busy", "true");
      refresh.textContent = "Reloading…";
      if (refreshed) refreshed.textContent = "Reloading the control interface…";
      window.location.reload();
    });
  }

  window.addEventListener("pageshow", () => {
    if (!refresh) return;
    refresh.disabled = false;
    refresh.removeAttribute("aria-busy");
    refresh.textContent = "Reload console";
  });

  const titles = new Map([
    ["overview", "Platform overview"],
    ["pools", "Pool operations"],
    ["risk", "Risk and security"],
    ["revenue", "Platform revenue"],
    ["billing", "Plans and payments"],
    ["infrastructure", "Infrastructure"],
    ["audit", "Administrative audit trail"]
  ]);

  const activate = id => {
    for (const link of links) {
      const selected = link.getAttribute("href") === "#" + id;
      if (selected) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      link.classList.toggle("active", selected);
    }
    if (title && titles.has(id)) title.textContent = titles.get(id);
  };

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) activate(visible.target.id);
    }, { rootMargin: "-18% 0px -68% 0px", threshold: [0, 0.15, 0.4] });
    for (const section of sections) observer.observe(section);
  }

  for (const link of links) {
    link.addEventListener("click", () => activate(link.getAttribute("href").slice(1)));
  }

  function setAuditMessage(message, state) {
    if (auditStatus) auditStatus.textContent = state || "Unavailable";
    if (auditBody && auditTotal === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.className = "empty-cell";
      cell.textContent = message;
      row.appendChild(cell);
      auditBody.replaceChildren(row);
    }
    if (auditCount) auditCount.textContent = message;
  }

  function addCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value == null || value === "" ? "—" : String(value);
    row.appendChild(cell);
  }

  async function loadAudit(append) {
    if (auditBusy || !auditBody || typeof window.poolShieldAdminApi !== "function") return;
    auditBusy = true;
    if (auditMore) auditMore.disabled = true;
    if (!append) {
      auditCursor = null;
      auditTotal = 0;
      auditBody.replaceChildren();
      setAuditMessage("Loading verified audit records…", "Loading");
    }
    try {
      const query = new URLSearchParams({ limit: "25" });
      if (append && auditCursor) query.set("before", auditCursor);
      const response = await window.poolShieldAdminApi("/api/audit?" + query.toString());
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error("Your session does not have permission to read audit records.");
        }
        if (response.status === 503) throw new Error("Audit storage is not configured or is temporarily unavailable.");
        throw new Error("Audit records could not be loaded.");
      }
      const data = await response.json();
      if (!data || !Array.isArray(data.events)) throw new Error("Audit service returned an invalid response.");
      if (!append) auditBody.replaceChildren();
      for (const event of data.events) {
        const row = document.createElement("tr");
        addCell(row, event.actorSubject);
        addCell(row, event.action);
        addCell(row, event.target);
        let timestamp = "—";
        if (event.occurredAt) {
          const parsed = new Date(event.occurredAt);
          if (!Number.isNaN(parsed.getTime())) timestamp = parsed.toLocaleString();
        }
        addCell(row, timestamp);
        addCell(row, event.outcome);
        auditBody.appendChild(row);
        auditTotal += 1;
      }
      auditCursor = data.nextBefore || null;
      if (!auditTotal) setAuditMessage("No audit events have been recorded yet.", "Connected · empty");
      else {
        if (auditStatus) auditStatus.textContent = "Connected";
        if (auditCount) auditCount.textContent = auditTotal + " event" + (auditTotal === 1 ? "" : "s") + " loaded in this session.";
      }
      if (auditMore) auditMore.disabled = !auditCursor || data.events.length === 0;
    } catch (error) {
      setAuditMessage(error && error.message ? error.message : "Audit records are unavailable.", "Unavailable");
      if (auditMore) auditMore.disabled = true;
    } finally {
      auditBusy = false;
    }
  }

  if (auditMore) auditMore.addEventListener("click", () => loadAudit(true));
  window.addEventListener("poolshield:admin-authenticated", () => loadAudit(false));
})();