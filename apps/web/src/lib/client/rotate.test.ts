import { describe, expect, it } from "vitest";
import { nextRotation, turnedSize } from "./rotate.ts";

describe("rotate", () => {
  it("turns a quarter at a time, back to the start after four", () => {
    expect([0, 90, 180, 270].map(nextRotation)).toEqual([90, 180, 270, 0]);
  });

  it("swaps width and height", () => {
    expect(turnedSize({ width: 2048, height: 1536 })).toEqual({
      width: 1536,
      height: 2048,
    });
  });
});
