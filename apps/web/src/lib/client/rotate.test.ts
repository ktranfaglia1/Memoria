import { describe, expect, it } from "vitest";
import { sidewaysFit, turnedBy, turnedSize } from "./rotate.ts";

describe("rotate", () => {
  it("turns clockwise by quarters, round past the start", () => {
    expect([0, 90, 180, 270].map((r) => turnedBy(r, 1))).toEqual([
      90, 180, 270, 0,
    ]);
    expect(turnedBy(270, 3)).toBe(180);
  });

  it("swaps width and height for odd quarters only", () => {
    const size = { width: 2048, height: 1536 };
    expect(turnedSize(size, 1)).toEqual({ width: 1536, height: 2048 });
    expect(turnedSize(size, 2)).toEqual(size);
  });

  it("keeps a turned photo inside its box", () => {
    const box = { width: 1000, height: 500 };
    // 2:1 fills the box; on its side it must shrink to the box's height.
    expect(sidewaysFit({ width: 200, height: 100 }, box)).toBe(0.5);
    // And a tall one grows when it's laid flat.
    expect(sidewaysFit({ width: 100, height: 200 }, box)).toBe(2);
    expect(sidewaysFit({ width: 0, height: 0 }, box)).toBe(1);
  });
});
