import { describe, expect, it } from "vitest";
import { milestoneFor } from "./milestones.ts";

describe("milestoneFor", () => {
  it("is nothing below 1,000", () => {
    expect(milestoneFor(0)).toBeNull();
    expect(milestoneFor(999)).toBeNull();
  });

  it("is the biggest one reached", () => {
    expect(milestoneFor(1_000)).toBe(1_000);
    expect(milestoneFor(4_999)).toBe(1_000);
    expect(milestoneFor(5_000)).toBe(5_000);
    expect(milestoneFor(12_345)).toBe(10_000);
    expect(milestoneFor(250_000)).toBe(100_000);
  });
});
