import type { Slide } from "@memoria/shared";

/** The slideshow's options, kept on this device. */

export const SPEEDS = [3, 5, 8, 15, 30] as const;
export const ORDERS = ["oldest", "newest", "shuffled"] as const;
export const TRANSITIONS = ["fade", "zoom", "cut"] as const;
export const BACKDROPS = ["blur", "black"] as const;

export interface SlideshowSettings {
  seconds: (typeof SPEEDS)[number];
  order: (typeof ORDERS)[number];
  transition: (typeof TRANSITIONS)[number];
  /** What fills the screen beside a photo of another shape. */
  backdrop: (typeof BACKDROPS)[number];
  videos: boolean;
  sound: boolean;
  /** The month and year in the corner. */
  dates: boolean;
}

export const DEFAULT_SETTINGS: SlideshowSettings = {
  seconds: 8,
  order: "oldest",
  transition: "fade",
  backdrop: "blur",
  videos: true,
  sound: false,
  dates: true,
};

const oneOf = <T>(options: readonly T[], value: unknown, fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

/** Settings from storage; anything missing or unknown gets its default. */
export function parseSettings(json: string | null): SlideshowSettings {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(json ?? "{}");
    if (value && typeof value === "object")
      saved = value as Record<string, unknown>;
  } catch {
    // Not ours, or damaged: start again.
  }
  const d = DEFAULT_SETTINGS;
  const flag = (key: "videos" | "sound" | "dates") =>
    typeof saved[key] === "boolean" ? saved[key] : d[key];
  return {
    seconds: oneOf(SPEEDS, saved.seconds, d.seconds),
    // `shuffle` is how the order was saved before there were three.
    order: oneOf(
      ORDERS,
      saved.order,
      saved.shuffle === true ? "shuffled" : d.order,
    ),
    transition: oneOf(TRANSITIONS, saved.transition, d.transition),
    backdrop: oneOf(BACKDROPS, saved.backdrop, d.backdrop),
    videos: flag("videos"),
    sound: flag("sound"),
    dates: flag("dates"),
  };
}

/** A shuffled copy (Fisher–Yates). */
export function shuffled<T>(items: readonly T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The slides to show, in order; `slides` come oldest first. */
export function deck(
  slides: readonly Slide[],
  { videos, order }: Pick<SlideshowSettings, "videos" | "order">,
): Slide[] {
  const kept = slides.filter((slide) => videos || !slide.video);
  if (order === "shuffled") return shuffled(kept);
  return order === "newest" ? kept.reverse() : kept;
}

/** "about 9 min": how long it takes to see them all once. */
export function runningTime(count: number, seconds: number): string {
  const minutes = Math.round((count * seconds) / 60);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `about ${minutes} min`;
  const hours = Math.round(minutes / 30) / 2;
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}
