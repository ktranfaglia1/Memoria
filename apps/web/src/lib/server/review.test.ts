import { describe, expect, it } from "vitest";
import { busiestMonth, reviewYearFor } from "./review.ts";

describe("reviewYearFor", () => {
  it("looks back on last year through January 14th", () => {
    expect(reviewYearFor({ year: 2027, month: 1, day: 1 })).toBe(2026);
    expect(reviewYearFor({ year: 2027, month: 1, day: 14 })).toBe(2026);
  });

  it("is quiet the rest of the year", () => {
    expect(reviewYearFor({ year: 2027, month: 1, day: 15 })).toBeNull();
    expect(reviewYearFor({ year: 2026, month: 12, day: 31 })).toBeNull();
    expect(reviewYearFor({ year: 2027, month: 2, day: 1 })).toBeNull();
  });
});

describe("busiestMonth", () => {
  it("picks the month with the most, the earlier on a tie", () => {
    expect(busiestMonth([1, 5, 2, 5, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(1);
    expect(busiestMonth([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9])).toBe(11);
  });

  it("is nothing for an empty year", () => {
    expect(busiestMonth(Array.from({ length: 12 }, () => 0))).toBeNull();
  });
});
