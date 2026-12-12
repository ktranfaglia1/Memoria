import { useEffect, useRef, useState } from "react";
import { derivativeUrl } from "@memoria/shared";

/**
 * "Say cheese": tap the Memoria logo five times quickly (or type "cheese"
 * on a computer). A camera flash, then a print slides out from under the
 * logo and develops into a random photo; tap it to open the photo.
 */

const TAPS = 5;
const TAP_GAP_MS = 1500;
const TAPS_KEY = "memoria:logo-taps";
const STAY_MS = 15_000;

type Photo = { id: string; rotation: number } | null;

interface Shot {
  key: number;
  /** undefined while the random photo is on its way. */
  photo: Photo | undefined;
  left: number;
  top: number;
}

export default function Cheese() {
  const [shot, setShot] = useState<Shot | null>(null);
  const [leaving, setLeaving] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  useEffect(() => {
    async function snap() {
      if (busy.current) return;
      busy.current = true;
      const logo = document
        .querySelector("a[data-logo]")
        ?.getBoundingClientRect();
      const key = Date.now();
      setLeaving(false);
      setShot({
        key,
        photo: undefined,
        left: Math.max(12, logo?.left ?? 12),
        top: Math.max(12, (logo?.bottom ?? 0) + 10),
      });
      let photo: Photo = null;
      try {
        const response = await fetch("/api/photos/random");
        if (response.ok)
          photo = ((await response.json()) as { photo: Photo }).photo;
      } catch {
        // A blank print is still a print.
      }
      setShot((current) =>
        current?.key === key ? { ...current, photo } : current,
      );
    }

    // Taps on the logo. Counted across a page change, since the first tap
    // from another page goes to Photos; on Photos it only scrolls to the top.
    function onClick(event: MouseEvent) {
      const logo = (event.target as Element | null)?.closest("a[data-logo]");
      if (!logo) return;
      if (window.location.pathname === "/" && !window.location.search) {
        event.preventDefault();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      let taps = 1;
      try {
        const last = JSON.parse(sessionStorage.getItem(TAPS_KEY) ?? "null") as {
          n: number;
          at: number;
        } | null;
        if (last && Date.now() - last.at < TAP_GAP_MS) taps = last.n + 1;
        sessionStorage.setItem(
          TAPS_KEY,
          JSON.stringify({ n: taps >= TAPS ? 0 : taps, at: Date.now() }),
        );
      } catch {
        return;
      }
      if (taps >= TAPS) void snap();
    }

    // "cheese", typed anywhere but a text field.
    let typed = "";
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest("input, textarea, select, [contenteditable]")
      )
        return;
      if (event.key.length !== 1) return;
      typed = (typed + event.key.toLowerCase()).slice(-6);
      if (typed === "cheese") {
        typed = "";
        void snap();
      }
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Put away by a tap elsewhere, Escape, or after a while.
  useEffect(() => {
    if (!shot) return;
    const away = () => setLeaving(true);
    const onDown = (event: PointerEvent) => {
      if (!printRef.current?.contains(event.target as Node)) away();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && away();
    const timer = window.setTimeout(away, STAY_MS);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [shot?.key]);

  useEffect(() => {
    if (!leaving) return;
    const done = window.setTimeout(() => {
      setShot(null);
      setLeaving(false);
      busy.current = false;
    }, 400);
    return () => window.clearTimeout(done);
  }, [leaving]);

  if (!shot) return null;
  const { photo } = shot;
  const picture = (
    <>
      <div className="aspect-square w-full overflow-hidden rounded-[2px] bg-accent-soft">
        {photo && (
          <img
            src={derivativeUrl("thumb", photo.id, photo.rotation)}
            alt=""
            className="size-full object-cover"
            style={{ animation: "develop 3.5s ease-out 0.5s both" }}
          />
        )}
      </div>
      <span className="block pt-2 pb-0.5 text-center font-serif text-base">
        Say cheese!
      </span>
    </>
  );
  return (
    <>
      <div
        key={`flash-${shot.key}`}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[60] bg-white"
        style={{ animation: "flash 0.7s ease-out both" }}
      />
      <div
        ref={printRef}
        key={shot.key}
        className="fixed z-[60] w-40 transition-opacity duration-300 sm:w-48"
        style={{
          left: shot.left,
          top: shot.top,
          opacity: leaving ? 0 : 1,
        }}
      >
        <div
          className="origin-top"
          style={{
            animation: "eject 0.8s cubic-bezier(0.2,0.8,0.3,1.1) 0.15s both",
          }}
        >
          {photo ? (
            <a
              href={`/?photo=${photo.id}`}
              className="block print shadow-xl"
              aria-label="Open this photo"
            >
              {picture}
            </a>
          ) : (
            <div className="print shadow-xl">{picture}</div>
          )}
        </div>
      </div>
    </>
  );
}
