import { describe, expect, it } from "vitest";
import { fromFields, toFields } from "./dates.ts";

describe("date fields", () => {
  it("reads back what it shows", () => {
    const time = new Date(2004, 6, 9, 8, 5).getTime();
    expect(toFields(time)).toEqual({ day: "2004-07-09", clock: "08:05" });
    expect(fromFields("2004-07-09", "08:05")).toBe(time);
  });

  it("takes noon for a day with no time", () => {
    expect(fromFields("1987-05-01", "")).toBe(
      new Date(1987, 4, 1, 12).getTime(),
    );
  });

  it("refuses what isn't a date", () => {
    expect(fromFields("", "10:00")).toBeNull();
    expect(fromFields("2024-02-31", "10:00")).toBeNull();
    expect(fromFields("0024-02-01", "10:00")).toBeNull();
  });
});
