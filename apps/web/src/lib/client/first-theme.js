// Light or dark before anything draws: the choice made in Memoria, else the
// device's own setting, followed live. BaseLayout puts this file in the page's
// head as it is, and astro.config.mjs allows exactly this text to run, so it
// can't import anything or be changed per page.
(() => {
  const KEY = "memoria:theme";
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const valid = (theme) =>
    theme === "light" || theme === "dark" ? theme : null;
  let choice = null;
  const show = () => {
    const theme = choice ?? (system.matches ? "dark" : "light");
    root.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "light" ? "#f6f1e8" : "#191512");
    document
      .querySelector('meta[name="color-scheme"]')
      ?.setAttribute("content", theme);
    window.dispatchEvent(new CustomEvent("memoria:theme", { detail: theme }));
  };
  try {
    if ("themeAccount" in root.dataset) {
      choice = valid(root.dataset.theme);
      if (choice) localStorage.setItem(KEY, choice);
      else localStorage.removeItem(KEY);
    } else {
      choice = valid(localStorage.getItem(KEY));
    }
  } catch {
    // No storage: the account (if any) still has it.
  }
  show();
  window.memoriaApplyTheme = (theme) => {
    choice = theme;
    show();
  };
  // The device switched, perhaps at sunset.
  system.addEventListener("change", show);
  // Changed in another tab.
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return;
    choice = valid(event.newValue);
    show();
  });
})();
