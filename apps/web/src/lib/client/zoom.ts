/**
 * Pinch to zoom in the viewer. A zoom is a scale and an offset (in pixels,
 * from the stage's centre), applied to the photo as
 * `translate(x, y) scale(s)` with the transform origin at its centre.
 */
export interface Zoom {
  s: number;
  x: number;
  y: number;
}

export const NO_ZOOM: Zoom = { s: 1, x: 0, y: 0 };

/** As close as a 2048px preview stays sharp enough on a phone. */
export const MAX_ZOOM = 4;

interface Point {
  x: number;
  y: number;
}

/** The stage the photo fills: its centre on screen and its size. */
export interface Stage extends Point {
  width: number;
  height: number;
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** Keeps the zoomed photo covering the stage: no panning past its edges. */
export function contain(zoom: Zoom, stage: Stage): Zoom {
  const s = clamp(zoom.s, 1, MAX_ZOOM);
  const maxX = ((s - 1) * stage.width) / 2;
  const maxY = ((s - 1) * stage.height) / 2;
  return { s, x: clamp(zoom.x, -maxX, maxX), y: clamp(zoom.y, -maxY, maxY) };
}

/**
 * The zoom while two fingers pinch: the point of the photo that was under
 * their midpoint when they touched down stays under it, at the scale their
 * spread has grown or shrunk by.
 */
export function pinched(
  from: Zoom,
  stage: Stage,
  start: [Point, Point],
  now: [Point, Point],
): Zoom {
  const spread = ([a, b]: [Point, Point]) => Math.hypot(a.x - b.x, a.y - b.y);
  const middle = ([a, b]: [Point, Point]) => ({
    x: (a.x + b.x) / 2 - stage.x,
    y: (a.y + b.y) / 2 - stage.y,
  });
  const s = clamp((from.s * spread(now)) / (spread(start) || 1), 1, MAX_ZOOM);
  const k = s / from.s;
  const m0 = middle(start);
  const m = middle(now);
  return contain(
    { s, x: m.x - k * (m0.x - from.x), y: m.y - k * (m0.y - from.y) },
    stage,
  );
}

/** One finger dragging a zoomed photo. */
export function panned(
  from: Zoom,
  stage: Stage,
  start: Point,
  now: Point,
): Zoom {
  return contain(
    { s: from.s, x: from.x + now.x - start.x, y: from.y + now.y - start.y },
    stage,
  );
}

/** Barely zoomed counts as not zoomed: it snaps back when the fingers lift. */
export function settled(zoom: Zoom): Zoom {
  return zoom.s < 1.05 ? NO_ZOOM : zoom;
}
