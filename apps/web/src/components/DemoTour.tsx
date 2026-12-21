import { useEffect, useState } from "react";
import { showToast } from "../lib/client/dialogs.ts";
import { isIos } from "../lib/client/ios.ts";
import { INSTALL_READY_EVENT, isInstalled } from "../lib/client/install.ts";

/**
 * The demo's Photos page: a short row of things worth trying, until it's
 * dismissed. One row, so the photos stay in view on a phone. Dismissing sets a
 * cookie, so the server leaves it out next time (index.astro).
 */
export default function DemoTour({ year }: { year: number | null }) {
  const [shown, setShown] = useState(true);
  // Shown where it can be installed: the browser offered (DemoBanner keeps
  // the offer), or an iPhone, which has no offer but can add it by hand.
  const [canInstall, setCanInstall] = useState(false);
  useEffect(() => {
    if (isInstalled()) return;
    const check = () =>
      setCanInstall(isIos() || Boolean(window.memoriaInstall));
    check();
    window.addEventListener(INSTALL_READY_EVENT, check);
    return () => window.removeEventListener(INSTALL_READY_EVENT, check);
  }, []);

  async function install() {
    const offer = window.memoriaInstall;
    if (!offer) {
      showToast("In Safari, tap Share, then Add to Home Screen.");
      return;
    }
    await offer.prompt();
    window.memoriaInstall = undefined;
    setCanInstall(false);
    if ((await offer.userChoice).outcome === "accepted")
      showToast("Installed. It resets every night, like the demo.");
  }

  function dismiss() {
    setShown(false);
    document.cookie =
      "demo-tour=dismissed; path=/; max-age=31536000; samesite=lax";
  }

  if (!shown) return null;
  const stops = [
    { href: "/slideshow", label: "Play a slideshow" },
    ...(year ? [{ href: `/year/${year}`, label: `Look back on ${year}` }] : []),
    { href: "/albums", label: "Make an album" },
    { href: "/upload", label: "Try adding a photo" },
    { href: "/admin", label: "See the home PC" },
  ];
  return (
    <section
      aria-labelledby="tour-heading"
      className="mt-4 rounded-xl border border-line bg-surface py-2.5 text-sm"
    >
      <div className="flex items-center justify-between gap-3 pr-1.5 pl-4">
        <p id="tour-heading">
          <strong className="font-semibold">New here?</strong> Open any photo to
          favorite, comment or rotate it, or:
        </p>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide these suggestions"
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-canvas"
        >
          ✕
        </button>
      </div>
      <ul className="mt-1.5 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-0.5">
        {stops.map((stop) => (
          <li key={stop.href} className="shrink-0">
            <a
              href={stop.href}
              className="block rounded-full bg-accent-soft px-3.5 py-1.5 font-medium whitespace-nowrap text-fg hover:text-accent"
            >
              {stop.label}
            </a>
          </li>
        ))}
        {canInstall && (
          <li className="shrink-0">
            <button
              type="button"
              onClick={() => void install()}
              className="block rounded-full bg-accent-soft px-3.5 py-1.5 font-medium whitespace-nowrap text-fg hover:text-accent"
            >
              Install the app
            </button>
          </li>
        )}
        {/* Not a stop like the others: last, quiet, for whoever looks. */}
        <li className="flex shrink-0 items-center pr-1">
          <a
            href="/admin#easter-eggs"
            className="px-1 py-1.5 whitespace-nowrap text-fg-muted hover:text-accent"
          >
            Psst… hidden extras ›
          </a>
        </li>
      </ul>
    </section>
  );
}
