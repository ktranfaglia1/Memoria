import { useEffect, useState } from "react";
import { MILESTONE_KEY } from "../lib/client/season.ts";
import { PrintArt, type Scene } from "./Doodle.tsx";
import { Particles } from "./Seasonal.tsx";

const SHOW_MS = 6000;
const SCENES: Scene[] = ["sun", "sea", "tree", "heart"];

/**
 * The library just passed another hundred photos: a shower of
 * little prints and a banner, once on each device.
 */
export default function Milestone({
  mark,
  preview = false,
}: {
  mark: number;
  /** Admin → Easter eggs: plays whatever this device has seen. */
  preview?: boolean;
}) {
  const [state, setState] = useState<"hidden" | "showing" | "leaving">(
    "hidden",
  );
  useEffect(() => {
    if (!preview) {
      try {
        if (Number(localStorage.getItem(MILESTONE_KEY) ?? 0) >= mark) return;
        localStorage.setItem(MILESTONE_KEY, String(mark));
      } catch {
        return;
      }
    }
    setState("showing");
    const fade = window.setTimeout(() => setState("leaving"), SHOW_MS);
    const end = window.setTimeout(() => setState("hidden"), SHOW_MS + 800);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(end);
    };
  }, [mark, preview]);

  if (state === "hidden") return null;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      style={{
        opacity: state === "leaving" ? 0 : 1,
        transition: "opacity 800ms ease-out",
      }}
    >
      {!still && (
        <div aria-hidden="true">
          <Particles
            count={26}
            motion="fall"
            seconds={[4, 6.5]}
            size={[28, 44]}
            sway={120}
            spin={540}
            shape={(i) => (
              <PrintArt
                scene={SCENES[i % SCENES.length]!}
                className="size-full"
              />
            )}
          />
        </div>
      )}
      <div className="absolute inset-x-0 top-[34%] flex justify-center px-6">
        <div
          className="rounded-2xl border border-line bg-surface/95 px-7 py-4 text-center shadow-lg"
          style={
            still
              ? undefined
              : { animation: "season-message 6s ease-out 0.3s both" }
          }
        >
          <p className="font-serif text-3xl font-medium sm:text-4xl">
            {mark.toLocaleString("en-US")} memories!
          </p>
          <p className="mt-1 text-sm text-fg-muted">
            The library just passed {mark.toLocaleString("en-US")} photos.
          </p>
        </div>
      </div>
    </div>
  );
}
