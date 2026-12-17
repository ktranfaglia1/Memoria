import { describe, expect, it } from "vitest";
import { nextReset, parseTurns } from "./guest-turns.ts";

describe("nextReset", () => {
  it("is the next 08:00 UTC", () => {
    expect(nextReset(Date.UTC(2026, 11, 16, 3))).toBe(
      Date.UTC(2026, 11, 16, 8),
    );
    expect(nextReset(Date.UTC(2026, 11, 16, 8))).toBe(
      Date.UTC(2026, 11, 17, 8),
    );
    expect(nextReset(Date.UTC(2026, 11, 31, 20))).toBe(Date.UTC(2027, 0, 1, 8));
  });
});

describe("parseTurns", () => {
  const id = "abcdefghijklmnop";
  const text = (until: number, turns: unknown) =>
    JSON.stringify({ until, turns });

  it("reads turns until the reset", () => {
    expect(parseTurns(text(100, { [id]: 90 }), 99)).toEqual({ [id]: 90 });
    expect(parseTurns(text(100, { [id]: 90 }), 100)).toEqual({});
  });

  it("drops anything that isn't a photo and a quarter turn", () => {
    expect(parseTurns(text(100, { [id]: 45, '"]{}': 90, abc: 90 }), 1)).toEqual(
      {},
    );
    expect(parseTurns(null, 1)).toEqual({});
    expect(parseTurns("not json", 1)).toEqual({});
    expect(parseTurns("[]", 1)).toEqual({});
  });
});
