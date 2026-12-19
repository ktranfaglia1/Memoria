import { describe, expect, it } from "vitest";
import { lightsFlicked } from "./fun.ts";

describe("lightsFlicked", () => {
  const now = 10_000;

  it("flicks on light, dark, light, dark", () => {
    // Three switches from light, the last landing on dark.
    expect(lightsFlicked([8_000, 9_000, now], "dark", now)).toBe(true);
  });

  it("flicks on dark, light, dark, light, dark", () => {
    // From dark, the third switch lands on light; the fourth on dark.
    expect(lightsFlicked([7_000, 8_000, 9_000], "light", 9_000)).toBe(false);
    expect(lightsFlicked([7_000, 8_000, 9_000, now], "dark", now)).toBe(true);
  });

  it("always ends on dark", () => {
    expect(lightsFlicked([8_000, 9_000, now], "light", now)).toBe(false);
  });

  it("needs three switches", () => {
    expect(lightsFlicked([9_000, now], "dark", now)).toBe(false);
  });

  it("needs them within a few seconds", () => {
    expect(lightsFlicked([1_000, 9_000, now], "dark", now)).toBe(false);
    expect(lightsFlicked([6_000, 9_000, now], "dark", now)).toBe(true);
  });
});
