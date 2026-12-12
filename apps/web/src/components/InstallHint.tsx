import { useEffect, useState } from "react";

const DISMISSED_KEY = "memoria.installHintDismissed";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/**
 * Suggests adding Memoria to the home screen. iPhone Safari has no install
 * button a page can show, so there it explains Share → Add to Home Screen;
 * browsers that support it get an Install button.
 */
export default function InstallHint() {
  const [mode, setMode] = useState<"ios" | "prompt" | null>(null);
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(
    null,
  );

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
      // Storage unavailable: show the hint for this visit only.
    }
    if (dismissed || isInstalled()) return;

    const isIos =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIos) setMode("ios");

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
      setMode("prompt");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function dismiss() {
    setMode(null);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Ignore: it just shows again next time.
    }
  }

  if (!mode) return null;
  return (
    <aside className="mt-4 flex items-start gap-3 rounded-xl border border-line bg-surface p-3 text-sm">
      <img
        src="/apple-touch-icon.png?v=2"
        alt=""
        className="size-10 shrink-0 rounded-lg"
      />
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">Get the Memoria app.</strong>{" "}
        {mode === "ios" ? (
          <>
            In Safari, tap the Share button, then{" "}
            <strong>Add to Home Screen</strong>.
          </>
        ) : (
          "Install it to open Memoria from your home screen."
        )}
        {mode === "prompt" && promptEvent && (
          <button
            type="button"
            onClick={async () => {
              await promptEvent.prompt();
              dismiss();
            }}
            className="mt-2 block font-medium text-accent"
          >
            Install
          </button>
        )}
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="px-1 text-fg-muted"
      >
        ✕
      </button>
    </aside>
  );
}
