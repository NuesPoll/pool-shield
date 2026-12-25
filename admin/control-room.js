"use strict";
(() => {
  const refresh = document.getElementById("refresh-status");
  const refreshed = document.getElementById("last-refreshed");
  const title = document.getElementById("page-title");
  const links = Array.from(document.querySelectorAll(".nav-link"));
  const sections = links.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);

  if (refreshed) refreshed.textContent = "Interface loaded " + new Date().toLocaleString() + " · live data sources unavailable";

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
    link.addEventListener("click", () => {
      const id = link.getAttribute("href").slice(1);
      activate(id);
    });
  }
})();