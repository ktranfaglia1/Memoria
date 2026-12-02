import { describe, expect, it } from "vitest";
import { fitSize } from "./derivatives.ts";

describe("fitSize", () => {
  it("makes the preview's long edge 2048 px", () => {
    expect(fitSize(4032, 3024, "preview")).toEqual({
      width: 2048,
      height: 1536,
    });
    expect(fitSize(3024, 4032, "preview")).toEqual({
      width: 1536,
      height: 2048,
    });
  });

  it("makes the thumbnail's short edge 400 px", () => {
    expect(fitSize(4032, 3024, "thumb")).toEqual({ width: 533, height: 400 });
    expect(fitSize(1170, 2532, "thumb")).toEqual({ width: 400, height: 866 });
  });

  it("never enlarges a small image", () => {
    expect(fitSize(300, 200, "thumb")).toEqual({ width: 300, height: 200 });
    expect(fitSize(1000, 800, "preview")).toEqual({ width: 1000, height: 800 });
  });
});
