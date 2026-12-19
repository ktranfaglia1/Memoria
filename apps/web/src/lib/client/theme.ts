/**
 * Light or dark: the device's own setting until one is chosen in Memoria (the
 * account menu's sun or moon button), then that choice. A family member's
 * choice is saved to their account (PUT /api/me/theme) and rendered by the
 * server on every page; a demo guest's stays on their device. Either way it
 * is also kept in localStorage, which the sign-in and offline pages read.
 *
 * html[data-theme] colours the page. The inline script at the top of
 * BaseLayout sets it before anything draws and puts `memoriaApplyTheme` on
 * window, which this module calls.
 */
export type Theme = "light" | "dark";

export const THEME_KEY = "memoria:theme";
/** Sent when the page's colours change: detail is "light" or "dark". */
export const THEME_EVENT = "memoria:theme";

declare global {
  interface Window {
    memoriaApplyTheme?: (theme: Theme) => void;
  }
}

/** The page's theme right now. */
export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Whether the page is dark right now. */
export function isDarkPage(): boolean {
  return currentTheme() === "dark";
}

/** Saved to the account (family members), not only this device. */
const savesToAccount = () => "themeAccount" in document.documentElement.dataset;

/** Quick switches save once, this long after the last. */
const SAVE_DELAY_MS = 700;
let saveTimer: number | undefined;
/** The caller waiting on the save, if one is pending. */
let waiting: ((saved: boolean) => void) | null = null;

async function saveToAccount(theme: Theme, leaving = false): Promise<boolean> {
  try {
    const response = await fetch("/api/me/theme", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme }),
      // Still sent if the page is closing.
      keepalive: leaving,
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Switches the page now and remembers the choice. Several quick switches
 * save only the last, so saves can't arrive out of order. Resolves false if
 * it couldn't be saved to the account (the page still switched); a switch
 * overtaken by a later one resolves true.
 */
export function chooseTheme(theme: Theme): Promise<boolean> {
  window.memoriaApplyTheme?.(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // No storage: the account (if any) still keeps it.
  }
  if (!savesToAccount()) return Promise.resolve(true);
  waiting?.(true);
  window.clearTimeout(saveTimer);
  return new Promise((resolve) => {
    waiting = resolve;
    saveTimer = window.setTimeout(() => {
      waiting = null;
      void saveToAccount(theme).then(resolve);
    }, SAVE_DELAY_MS);
  });
}

// Leaving before the save went out: send it now.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    if (!waiting) return;
    window.clearTimeout(saveTimer);
    const resolve = waiting;
    waiting = null;
    void saveToAccount(currentTheme(), true).then(resolve);
  });
}
