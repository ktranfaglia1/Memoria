import { describe, expect, it } from "vitest";
import { crossedSince, milestoneFor } from "./milestones.ts";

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

describe("crossedSince", () => {
  it("celebrates a mark passed in the window", () => {
    expect(crossedSince(1_003, 995)).toBe(1_000);
    expect(crossedSince(1_000, 999)).toBe(1_000);
  });

  it("stays quiet for a mark passed before it", () => {
    expect(crossedSince(1_200, 1_000)).toBeNull();
    expect(crossedSince(1_200, 1_150)).toBeNull();
  });

  it("stays quiet below the first mark", () => {
    expect(crossedSince(400, 0)).toBeNull();
  });

  it("names the biggest mark when a big import passes several", () => {
    expect(crossedSince(5_400, 900)).toBe(5_000);
  });
});
