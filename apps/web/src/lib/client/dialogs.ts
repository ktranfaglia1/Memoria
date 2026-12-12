/**
 * In-page replacements for the browser's confirm() and alert(), in
 * Memoria's own look. Plain DOM, so React islands and Astro page scripts
 * share them (only one toast shows at a time, wherever it came from).
 */

interface ConfirmOptions {
  title: string;
  /** A sentence or two under the title. */
  message?: string;
  /** The button that goes ahead, e.g. "Delete". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Red button: the action removes something. */
  danger?: boolean;
}

/** Asks a yes/no question in a modal; resolves true only for the confirm button. */
export function confirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = "Cancel",
  danger = false,
}: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className =
      "m-auto w-[min(24rem,calc(100%-2rem))] rounded-xl border border-line bg-surface p-5 text-fg backdrop:bg-black/50";
    dialog.setAttribute("aria-labelledby", "confirm-title");

    const heading = document.createElement("h2");
    heading.id = "confirm-title";
    heading.className = "font-serif text-xl font-medium";
    heading.textContent = title;
    dialog.appendChild(heading);

    if (message) {
      const text = document.createElement("p");
      text.className = "mt-2 text-sm text-fg-muted";
      text.textContent = message;
      dialog.appendChild(text);
    }

    const buttons = document.createElement("form");
    buttons.method = "dialog";
    buttons.className = "mt-5 flex justify-end gap-3 text-sm";
    const cancel = document.createElement("button");
    cancel.value = "cancel";
    cancel.className = "rounded-lg px-3 py-2";
    cancel.textContent = cancelLabel;
    const confirm = document.createElement("button");
    confirm.value = "confirm";
    confirm.className = danger
      ? "rounded-lg bg-danger px-4 py-2 font-semibold text-on-danger"
      : "rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent";
    confirm.textContent = confirmLabel;
    buttons.appendChild(cancel);
    buttons.appendChild(confirm);
    dialog.appendChild(buttons);

    // A tap on the dimmed area outside the box counts as Cancel.
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close("cancel");
    });
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "confirm");
      dialog.remove();
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    // Destructive questions start on Cancel, so Enter doesn't delete.
    (danger ? cancel : confirm).focus();
  });
}

interface ToastOptions {
  /** Shows an Undo button that calls this. */
  undo?: () => void;
  /** Shows a link, such as View → Recently deleted. */
  link?: { href: string; label: string };
  /** "error" for things that didn't work. */
  tone?: "info" | "error";
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** A short message at the bottom of the screen that goes away by itself. */
export function showToast(
  message: string,
  { undo, link, tone = "info" }: ToastOptions = {},
) {
  document.getElementById("memoria-toast")?.remove();
  clearTimeout(toastTimer);

  const toast = document.createElement("p");
  toast.id = "memoria-toast";
  toast.setAttribute("role", tone === "error" ? "alert" : "status");
  toast.className = `fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-sm rounded-lg px-4 py-3 text-center text-sm shadow-lg sm:bottom-8 ${
    tone === "error" ? "bg-danger text-on-danger" : "bg-fg text-canvas"
  }`;
  toast.textContent = message;

  if (undo) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ml-3 font-semibold underline underline-offset-2";
    button.textContent = "Undo";
    button.addEventListener("click", () => {
      hideToast();
      undo();
    });
    toast.appendChild(button);
  }

  if (link) {
    const anchor = document.createElement("a");
    anchor.href = link.href;
    anchor.className = "ml-3 font-semibold underline underline-offset-2";
    anchor.textContent = link.label;
    toast.appendChild(anchor);
  }

  document.body.appendChild(toast);
  toastTimer = setTimeout(
    hideToast,
    undo || link ? 7000 : tone === "error" ? 6000 : 4000,
  );
}

export function hideToast() {
  clearTimeout(toastTimer);
  document.getElementById("memoria-toast")?.remove();
}
