import { describe, expect, it } from "vitest";
import { parseCursor } from "./gallery.ts";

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
