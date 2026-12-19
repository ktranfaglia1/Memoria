/** Installing Memoria as an app. */

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    /** The browser's install offer, kept for the demo tour's Install stop. */
    memoriaInstall?: InstallPromptEvent;
  }
}

/** Sent on window when the browser offers to install. */
export const INSTALL_READY_EVENT = "memoria:install-ready";

/** Whether this is the installed app rather than a browser tab. */
export function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/**
 * Keeps the browser's install offer for a button to use, instead of the
 * browser showing its own.
 */
export function keepInstallOffer() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    window.memoriaInstall = event as InstallPromptEvent;
    window.dispatchEvent(new Event(INSTALL_READY_EVENT));
  });
}
