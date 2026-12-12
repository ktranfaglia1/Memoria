import { describe, expect, it } from "vitest";
import {
  dayKey,
  easterSunday,
  newYorkNow,
  seasonFor,
  thanksgivingDay,
} from "./season.ts";

const on = (year: number, month: number, day: number) =>
  seasonFor({ year, month, day });

describe("easterSunday", () => {
  it.each([
    [2024, 3, 31],
    [2025, 4, 20],
    [2026, 4, 5],
    [2027, 3, 28],
    [2038, 4, 25],
    [2285, 3, 22],
  ])("%i is %i/%i", (year, month, day) => {
    expect(easterSunday(year)).toEqual({ month, day });
  });
});

describe("thanksgivingDay", () => {
  it.each([
    [2024, 28],
    [2025, 27],
    [2026, 26],
    [2027, 25],
    [2029, 22],
  ])("%i is November %i", (year, day) => {
    expect(thanksgivingDay(year)).toBe(day);
  });
});

describe("seasonFor", () => {
  it("plays Christmas through December 26th, with the sleigh on the 24th and 25th", () => {
    expect(on(2026, 12, 1)).toEqual({ season: "christmas", sleigh: false });
    expect(on(2026, 12, 24)).toEqual({ season: "christmas", sleigh: true });
    expect(on(2026, 12, 25)).toEqual({ season: "christmas", sleigh: true });
    expect(on(2026, 12, 26)).toEqual({ season: "christmas", sleigh: false });
  });

  it("goes quiet winter until New Year's Eve, then New Year", () => {
    expect(on(2026, 12, 27)).toEqual({ season: "winter" });
    expect(on(2026, 12, 30)).toEqual({ season: "winter" });
    expect(on(2026, 12, 31)).toEqual({ season: "new-year" });
    expect(on(2027, 1, 1)).toEqual({
      season: "new-year",
      message: "Happy New Year!",
    });
  });

  it("brings the snowman out from January 2nd to March 19th", () => {
    expect(on(2027, 1, 2)).toEqual({ season: "winter", snowman: true });
    expect(on(2027, 3, 19)).toEqual({ season: "winter", snowman: true });
    expect(on(2027, 3, 20).season).toBe("spring");
  });

  it("keeps Valentine's and St. Patrick's Day", () => {
    expect(on(2027, 2, 14).season).toBe("valentines");
    expect(on(2027, 3, 17).season).toBe("st-patricks");
  });

  it("finds Easter, even in March", () => {
    expect(on(2026, 4, 5).season).toBe("easter");
    expect(on(2026, 4, 6).season).toBe("spring");
    expect(on(2027, 3, 28).season).toBe("easter");
  });

  it("runs summer from June 21st to September 21st, with July 4th", () => {
    expect(on(2026, 6, 20).season).toBe("spring");
    expect(on(2026, 6, 21).season).toBe("summer");
    expect(on(2026, 7, 4).season).toBe("july-4");
    expect(on(2026, 9, 21).season).toBe("summer");
  });

  it("turns to autumn, Halloween, then late autumn with Thanksgiving", () => {
    expect(on(2026, 9, 22).season).toBe("autumn");
    expect(on(2026, 10, 24).season).toBe("autumn");
    expect(on(2026, 10, 25).season).toBe("halloween");
    expect(on(2026, 10, 31).season).toBe("halloween");
    expect(on(2026, 11, 1).season).toBe("late-autumn");
    expect(on(2026, 11, 26)).toEqual({
      season: "thanksgiving",
      message: "Grateful for these memories",
    });
    expect(on(2026, 11, 27).season).toBe("late-autumn");
  });
});

describe("newYorkNow", () => {
  it("uses New York's date, not UTC's", () => {
    // 03:30 UTC on Dec 25th is still the evening of the 24th in New York.
    expect(newYorkNow(new Date("2026-12-25T03:30:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 24,
      hour: 22,
    });
  });
});

describe("dayKey", () => {
  it("pads the month and day", () => {
    expect(dayKey({ year: 2027, month: 1, day: 2 })).toBe("2027-01-02");
  });
});
