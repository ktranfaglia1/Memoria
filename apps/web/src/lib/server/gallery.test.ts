import { describe, expect, it } from "vitest";
import { cursorBefore } from "@memoria/shared";
import { onThisDayRanges, parseCursor, parseUserId } from "./gallery.ts";

describe("parseCursor", () => {
  it("reads the date and id of the last photo", () => {
    expect(parseCursor("1764201600000_abcdefghijklmnop")).toEqual({
      date: 1764201600000,
      id: "abcdefghijklmnop",
    });
  });

  it("accepts dates before 1970", () => {
    expect(parseCursor("-86400000_abcdefghijklmnop")?.date).toBe(-86400000);
  });

  it("ignores anything else", () => {
    expect(parseCursor(null)).toBeNull();
    expect(parseCursor("")).toBeNull();
    expect(parseCursor("123_ABC")).toBeNull();
    expect(parseCursor("1; drop table photos_abcdefghijklmnop")).toBeNull();
  });
});

describe("onThisDayRanges", () => {
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

  it("covers three days either side of today in each earlier year", () => {
    const ranges = onThisDayRanges(new Date("2026-12-14T18:30:00Z"), 3);
    expect(ranges).toEqual([
      [day("2025-12-11"), day("2025-12-18")],
      [day("2024-12-11"), day("2024-12-18")],
      [day("2023-12-11"), day("2023-12-18")],
    ]);
  });

  it("reaches across New Year", () => {
    const [last] = onThisDayRanges(new Date("2026-01-02T08:00:00Z"), 1);
    expect(last).toEqual([day("2024-12-30"), day("2025-01-06")]);
  });

  it("never includes this year", () => {
    const ranges = onThisDayRanges(new Date("2026-06-01T00:00:00Z"));
    expect(ranges).toHaveLength(100);
    expect(Math.max(...ranges.map(([, end]) => end))).toBeLessThan(
      day("2026-01-01"),
    );
  });
});

describe("parseUserId", () => {
  it("accepts URL-safe ids", () => {
    expect(parseUserId("aZ09_-x")).toBe("aZ09_-x");
  });
  it("rejects anything else", () => {
    expect(parseUserId(null)).toBeNull();
    expect(parseUserId("")).toBeNull();
    expect(parseUserId("a b")).toBeNull();
    expect(parseUserId("x".repeat(65))).toBeNull();
  });
});

describe("cursorBefore", () => {
  it("is a valid cursor just before the given time", () => {
    const start2020 = Date.UTC(2020, 0, 1);
    expect(parseCursor(cursorBefore(start2020))).toEqual({
      date: start2020 - 1,
      id: "zzzzzzzzzzzzzzzz",
    });
  });
});
