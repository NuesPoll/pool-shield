(() => {
  const control = document.getElementById("theme-choice");
  const allowed = ["system", "light", "dark"];
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  let saved = "system";

  try {
    saved = localStorage.getItem("pool-shield-theme") || "system";
  } catch {}

  function applyThemeColor(value) {
    if (!themeMeta) return;
    const dark = value === "dark" || (value === "system" && systemDark.matches);
    themeMeta.content = dark ? "#101613" : "#F5F7F4";
  }

  function apply(value) {
    if (!allowed.includes(value)) value = "system";
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
    control.value = value;
    applyThemeColor(value);
  }

  apply(saved);
  control.addEventListener("change", () => {
    apply(control.value);
    try {
      localStorage.setItem("pool-shield-theme", control.value);
    } catch {}
  });

  if (typeof systemDark.addEventListener === "function") {
    systemDark.addEventListener("change", () => {
      if (control.value === "system") applyThemeColor("system");
    });
  } else if (typeof systemDark.addListener === "function") {
    systemDark.addListener(() => {
      if (control.value === "system") applyThemeColor("system");
    });
  }
})();
