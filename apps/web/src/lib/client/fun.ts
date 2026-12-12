/** Small easter eggs that need no React. */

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

let shuffling = false;

/**
 * "Shuffle the deck": the photo tiles on screen flip, gather into a pile in
 * the middle, riffle, and deal themselves back into place. Only the look
 * changes; the order stays.
 */
export function shuffleDeck() {
  if (shuffling || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  const tiles = [
    ...document.querySelectorAll<HTMLElement>("section[data-year] li"),
  ]
    .map((tile) => ({ tile, rect: tile.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > 0 && rect.top < window.innerHeight)
    .slice(0, 60);
  if (tiles.length === 0) return;
  shuffling = true;
  // Above the sticky month headings while they fly.
  for (const { tile } of tiles) {
    tile.style.position = "relative";
    tile.style.zIndex = "30";
  }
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
  void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
    for (const { tile } of tiles) {
      tile.style.position = "";
      tile.style.zIndex = "";
    }
    shuffling = false;
  });
}
