import { DEMO_RESET_HOUR } from "../server/demo-rules.ts";
import { turnedBy } from "./rotate.ts";

/**
 * Photos a demo guest has turned. Turning a photo on the family site redraws
 * its thumbnail and preview for everyone; the samples are shared by strangers,
 * so a guest's turns are only kept in this browser, until the demo's nightly
 * reset, and nothing saved changes. Always empty on the family site.
 */
const KEY = "memoria:demo-turns";
const STYLE_ID = "guest-turns";

interface Saved {
  until: number;
  /** Photo id → degrees clockwise (90, 180 or 270). */
  turns: Record<string, number>;
}

/** When the demo is next put back the way it started. */
export function nextReset(now: number): number {
  const reset = new Date(now).setUTCHours(DEMO_RESET_HOUR, 0, 0, 0);
  return reset > now ? reset : reset + 24 * 60 * 60 * 1000;
}

/** What's stored, dropping anything out of date or not ours. */
export function parseTurns(
  text: string | null,
  now: number,
): Record<string, number> {
  try {
    const saved = JSON.parse(text ?? "null") as Partial<Saved> | null;
    if (!saved?.turns || !(Number(saved.until) > now)) return {};
    return Object.fromEntries(
      Object.entries(saved.turns).filter(
        ([id, turn]) =>
          /^[a-z2-7]{16}$/.test(id) && [90, 180, 270].includes(turn),
      ),
    );
  } catch {
    return {};
  }
}

// Kept here too, so turning works without storage (until the page changes).
let turns: Record<string, number> | null = null;

function load(): Record<string, number> {
  if (turns) return turns;
  try {
    turns = parseTurns(localStorage.getItem(KEY), Date.now());
  } catch {
    turns = {};
  }
  return turns;
}

/** How far this guest has turned a photo, in quarters clockwise. */
export function guestQuarters(photoId: string): number {
  return typeof window === "undefined" ? 0 : (load()[photoId] ?? 0) / 90;
}

/** Turns a photo one more quarter, for this guest. */
export function turnForGuest(photoId: string): void {
  const { [photoId]: turn = 0, ...others } = load();
  const next = turnedBy(turn, 1);
  turns = next === 0 ? others : { ...others, [photoId]: next };
  try {
    const saved: Saved = { until: nextReset(Date.now()), turns };
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // No storage: it lasts until the page changes.
  }
  showGuestTurns();
}

/** A new guest starts with nothing turned. */
export function forgetGuestTurns(): void {
  turns = {};
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored either.
  }
}

/**
 * Turns every small copy of those photos on the page, wherever it's shown: a
 * style rule for each, as they're all cropped to squares. The full-size ones
 * (viewer, slideshow) also have to be fitted again, and do it themselves.
 */
export function showGuestTurns(): void {
  let style = document.querySelector<HTMLStyleElement>(`#${STYLE_ID}`);
  const rules = Object.entries(load()).map(
    ([id, turn]) => `img[src^="/api/photos/${id}/"]{rotate:${turn}deg;}`,
  );
  if (rules.length === 0) {
    style?.remove();
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = rules.join("\n");
}
