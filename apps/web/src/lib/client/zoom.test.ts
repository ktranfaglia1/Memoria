import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM,
  NO_ZOOM,
  contain,
  panned,
  pinched,
  settled,
} from "./zoom.ts";

// A 400×800 stage centred at (200, 400).
const stage = { x: 200, y: 400, width: 400, height: 800 };

describe("pinched", () => {
  it("doubles the scale when the fingers spread twice as far", () => {
    const zoom = pinched(
      NO_ZOOM,
      stage,
      [
        { x: 150, y: 400 },
        { x: 250, y: 400 },
      ],
      [
        { x: 100, y: 400 },
        { x: 300, y: 400 },
      ],
    );
    expect(zoom).toEqual({ s: 2, x: 0, y: 0 });
  });

  it("keeps the point under the fingers in place", () => {
    // Pinch around (300, 500): 100px right of and below the centre.
    const zoom = pinched(
      NO_ZOOM,
      stage,
      [
        { x: 250, y: 500 },
        { x: 350, y: 500 },
      ],
      [
        { x: 200, y: 500 },
        { x: 400, y: 500 },
      ],
    );
    // That point moves out to 200px at 2x; the offset pulls it back to 100.
    expect(zoom).toEqual({ s: 2, x: -100, y: -100 });
  });

  it("stays between 1x and the most zoom", () => {
    const close = [
      { x: 199, y: 400 },
      { x: 201, y: 400 },
    ] as [{ x: number; y: number }, { x: number; y: number }];
    const far = [
      { x: 0, y: 400 },
      { x: 400, y: 400 },
    ] as typeof close;
    expect(pinched(NO_ZOOM, stage, far, close).s).toBe(1);
    expect(pinched(NO_ZOOM, stage, close, far).s).toBe(MAX_ZOOM);
  });
});

describe("panned", () => {
  it("moves with the finger, but not past the photo's edges", () => {
    const zoom = { s: 2, x: 0, y: 0 };
    expect(panned(zoom, stage, { x: 0, y: 0 }, { x: 50, y: -30 })).toEqual({
      s: 2,
      x: 50,
      y: -30,
    });
    // At 2x the photo reaches 200px past each side and 400px past top and bottom.
    expect(panned(zoom, stage, { x: 0, y: 0 }, { x: 999, y: -999 })).toEqual({
      s: 2,
      x: 200,
      y: -400,
    });
  });
});

describe("contain and settled", () => {
  it("can't pan an unzoomed photo", () => {
    expect(contain({ s: 1, x: 40, y: 10 }, stage)).toEqual(NO_ZOOM);
  });

  it("snaps a barely zoomed photo back", () => {
    expect(settled({ s: 1.03, x: 5, y: 5 })).toBe(NO_ZOOM);
    expect(settled({ s: 1.5, x: 5, y: 5 })).toEqual({ s: 1.5, x: 5, y: 5 });
  });
});
