import { describe, expect, it } from "vitest";
import { crossedSince, milestoneFor, previewMilestone } from "./milestones.ts";

describe("previewMilestone", () => {
  it("is a hundred up to the library's own milestone", () => {
    expect(previewMilestone(5_432, 0)).toBe(100);
    expect(previewMilestone(5_432, 0.999)).toBe(5_400);
  });

  it("goes up to 1,000 for a small library", () => {
    expect(previewMilestone(40, 0)).toBe(100);
    expect(previewMilestone(40, 0.999)).toBe(1_000);
  });
});

describe("milestoneFor", () => {
  it("is nothing below 100", () => {
    expect(milestoneFor(0)).toBeNull();
    expect(milestoneFor(99)).toBeNull();
  });

  it("is the biggest hundred reached", () => {
    expect(milestoneFor(100)).toBe(100);
    expect(milestoneFor(199)).toBe(100);
    expect(milestoneFor(200)).toBe(200);
    expect(milestoneFor(12_345)).toBe(12_300);
  });
});

describe("crossedSince", () => {
  it("celebrates a mark passed in the window", () => {
    expect(crossedSince(303, 295)).toBe(300);
    expect(crossedSince(1_000, 999)).toBe(1_000);
  });

  it("stays quiet for a mark passed before it", () => {
    expect(crossedSince(1_250, 1_200)).toBeNull();
    expect(crossedSince(1_299, 1_210)).toBeNull();
  });

  it("stays quiet below the first mark", () => {
    expect(crossedSince(40, 0)).toBeNull();
  });

  it("names the biggest mark when a big import passes several", () => {
    expect(crossedSince(5_420, 900)).toBe(5_400);
  });
});
