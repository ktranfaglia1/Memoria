import { describe, expect, it } from "vitest";
import { cursorBefore } from "@memoria/shared";
import { dayOfYearOf, parseCursor, parseUserId } from "./gallery.ts";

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

describe("dayOfYearOf", () => {
  it("counts from 1 on January 1st", () => {
    expect(dayOfYearOf(new Date("2026-01-01T12:00:00Z"))).toBe(1);
    expect(dayOfYearOf(new Date("2026-12-31T00:00:00Z"))).toBe(365);
    expect(dayOfYearOf(new Date("2024-12-31T23:59:00Z"))).toBe(366);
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
