/** Small easter eggs that need no React. */
import { isDarkPage } from "./theme.ts";

/** A click handler that calls `then` after `taps` clicks, each within `gapMs` of the last. */
export function tapCounter(taps: number, gapMs: number, then: () => void) {
  let count = 0;
  let last = 0;
  return () => {
    const now = performance.now();
    count = now - last < gapMs ? count + 1 : 1;
    last = now;
    if (count >= taps) {
      count = 0;
      then();
    }
  };
}

/** One trick at a time: they all move the same tiles. */
let playing = false;

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Photo tiles on screen now. */
function tilesOnScreen(most = 60) {
  return [...document.querySelectorAll<HTMLElement>("section[data-year] li")]
    .map((tile) => ({ tile, rect: tile.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > 0 && rect.top < window.innerHeight)
    .slice(0, most);
}

/** Lifts tiles above the sticky month headings while `animations` run. */
async function lifted(tiles: HTMLElement[], animations: Animation[]) {
  for (const tile of tiles) {
    tile.style.position = "relative";
    tile.style.zIndex = "30";
  }
  await Promise.allSettled(animations.map((a) => a.finished));
  for (const tile of tiles) {
    tile.style.position = "";
    tile.style.zIndex = "";
  }
  playing = false;
}

/**
 * Calls a trick when its word is typed anywhere but a text field, on a
 * computer (as "cheese" does for Say cheese).
 */
export function typedWords(words: Record<string, () => void>) {
  const longest = Math.max(...Object.keys(words).map((w) => w.length));
  let typed = "";
  document.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.key.length !== 1 ||
      target?.closest("input, textarea, select, [contenteditable]")
    )
      return;
    typed = (typed + event.key.toLowerCase()).slice(-longest);
    for (const [word, then] of Object.entries(words)) {
      if (typed.endsWith(word)) {
        typed = "";
        then();
      }
    }
  });
}

/**
 * "Gravity": the photos on screen drop to the bottom of the window, bounce,
 * lie there a moment, then float back up into place.
 */
export function dropEverything() {
  if (playing || still()) return;
  const tiles = tilesOnScreen();
  if (tiles.length === 0) return;
  playing = true;
  const floor = window.innerHeight;
  const jitter = (n: number) => (Math.random() - 0.5) * n;
  const animations = tiles.map(({ tile, rect }) => {
    // Piled up a little, not all flat on the floor.
    const fall = Math.max(0, floor - rect.bottom - Math.random() * 40);
    const turn = jitter(50);
    const down = `translate(${jitter(30)}px, ${fall}px) rotate(${turn}deg)`;
    const bounce = `translate(${jitter(30)}px, ${fall - 18 - Math.random() * 14}px) rotate(${turn * 0.8}deg)`;
    return tile.animate(
      [
        { transform: "none", easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
        { transform: down, offset: 0.3, easing: "ease-out" },
        { transform: bounce, offset: 0.37, easing: "ease-in" },
        { transform: down, offset: 0.44 },
        { transform: down, offset: 0.7, easing: "ease-in-out" },
        { transform: "none" },
      ],
      { duration: 3200, delay: Math.random() * 250 },
    );
  });
  void lifted(
    tiles.map(({ tile }) => tile),
    animations,
  );
}

/** Sent (on window) when the lights are flicked: Photos runs the darkroom. */
export const DARKROOM_EVENT = "memoria:darkroom";

/** How many theme switches, and within how long, flick the lights. */
const FLICKS = 3;
const FLICK_WINDOW_MS = 4000;

/**
 * Whether the theme switches at `times` (oldest first, the latest just now)
 * flick the lights: at least three within a few seconds, landing on dark.
 * Light, dark, light, dark does it; so does dark, light, dark, light, dark.
 */
export function lightsFlicked(
  times: readonly number[],
  landedOn: "light" | "dark",
  now: number,
): boolean {
  return (
    landedOn === "dark" &&
    times.filter((t) => now - t <= FLICK_WINDOW_MS).length >= FLICKS
  );
}

/**
 * "Darkroom": a red safelight comes on, the photos on screen turn to blank
 * paper, then develop one by one, like prints in a tray. Returns whether it
 * played.
 */
export function darkroom(): boolean {
  if (playing || still()) return false;
  const tiles = tilesOnScreen();
  if (tiles.length === 0) return false;
  playing = true;
  const step = Math.min(140, 2200 / tiles.length);
  const DEVELOP_MS = 2200;
  const total = 1400 + step * tiles.length + DEVELOP_MS + 800;

  // Multiplied over the page: the dark page stays dark and the paper glows
  // red. A light page needs less of it.
  const light = document.createElement("div");
  light.setAttribute("aria-hidden", "true");
  light.style.cssText = `position:fixed;inset:0;z-index:40;pointer-events:none;mix-blend-mode:multiply;background:${
    isDarkPage() ? "rgb(235 45 30 / 0.85)" : "rgb(190 30 20 / 0.32)"
  }`;
  document.body.appendChild(light);
  const glow = light.animate(
    [
      { opacity: 0 },
      { opacity: 1, offset: 0.12 },
      { opacity: 1, offset: 0.85 },
      { opacity: 0 },
    ],
    { duration: total, easing: "ease-in-out" },
  );
  void glow.finished.finally(() => light.remove());

  // Every step lists the same filters in the same order, so each blends
  // smoothly into the next. Blank paper is off-white; the picture comes up
  // faint and warm, then sharpens.
  const filter = (b: number, i: number, s: number, c: number) =>
    `brightness(${b}) invert(${i}) sepia(${s}) contrast(${c})`;
  const photo = filter(1, 0, 0, 1);
  const paper = filter(0, 0.94, 0.2, 1);
  const faint = filter(1.15, 0.3, 0.6, 0.7);
  const at = (ms: number) => Math.min(1, ms / total);
  const animations = tiles.map(({ tile }, i) => {
    const start = 1400 + step * i;
    return tile.animate(
      [
        { filter: photo },
        { filter: paper, offset: at(700) },
        { filter: paper, offset: at(start) },
        { filter: faint, offset: at(start + DEVELOP_MS * 0.55) },
        { filter: photo, offset: at(start + DEVELOP_MS) },
        { filter: photo },
      ],
      { duration: total, easing: "ease-in-out" },
    );
  });
  void lifted([], [glow, ...animations]);
  return true;
}

/**
 * "Shuffle the deck": the photo tiles on screen flip, gather into a pile in
 * the middle, riffle, and deal themselves back into place. Only the look
 * changes; the order stays.
 */
export function shuffleDeck() {
  if (playing || still()) return;
  const tiles = tilesOnScreen();
  if (tiles.length === 0) return;
  playing = true;
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const jitter = (n: number) => (Math.random() - 0.5) * n;
  const animations = tiles.map(({ tile, rect }, i) => {
    const toPile = `translate(${cx - rect.left - rect.width / 2 + jitter(16)}px, ${cy - rect.top - rect.height / 2 + jitter(16)}px)`;
    // Dealt through another tile's place on the way home.
    const other = tiles[Math.floor(Math.random() * tiles.length)]!.rect;
    const via = `translate(${other.left - rect.left}px, ${other.top - rect.top}px)`;
    const turn = jitter(30);
    return tile.animate(
      [
        { transform: "none" },
        { transform: "rotateY(90deg) scale(0.9)", offset: 0.14 },
        {
          transform: `${toPile} rotate(${turn}deg) scale(0.6)`,
          offset: 0.34,
        },
        {
          transform: `${toPile} rotate(${-turn}deg) scale(0.6)`,
          offset: 0.58,
        },
        { transform: `${via} rotate(${jitter(8)}deg) scale(0.9)`, offset: 0.8 },
        { transform: "none" },
      ],
      { duration: 1900, delay: i * 12, easing: "ease-in-out" },
    );
  });
  void lifted(
    tiles.map(({ tile }) => tile),
    animations,
  );
}
