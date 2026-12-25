"use strict";
(() => {
 const refresh = document.getElementById("refresh");
 const updated = document.getElementById("updated");
 if (refresh) refresh.addEventListener("click", () => {
   refresh.disabled = true;
   refresh.textContent = "Refreshing…";
   window.location.reload();
 });
 if (updated) updated.textContent = "Snapshot: " + new Date().toLocaleString();
 const links = Array.from(document.querySelectorAll(".nav"));
 const sections = links.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);
 if ("IntersectionObserver" in window) {
   const observer = new IntersectionObserver(entries => {
     const visible = entries.filter(entry => entry.isIntersecting).sort((a,b) => b.intersectionRatio-a.intersectionRatio)[0];
     if (!visible) return;
     for (const link of links) {
       const active = link.getAttribute("href") === "#" + visible.target.id;
       if (active) link.setAttribute("aria-current","page"); else link.removeAttribute("aria-current");
       link.classList.toggle("active",active);
     }
   }, { rootMargin: "-15% 0px -70% 0px", threshold: [0,.2,.5] });
   for (const section of sections) observer.observe(section);
 }
})();