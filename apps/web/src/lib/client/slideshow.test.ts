import { describe, expect, it } from "vitest";
import type { Slide } from "@memoria/shared";
import {
  DEFAULT_SETTINGS,
  deck,
  parseSettings,
  runningTime,
} from "./slideshow.ts";

const slide = (id: string, video = false) => ({ id, video }) as Slide;
const slides = [slide("a"), slide("b", true), slide("c")];

describe("slideshow settings", () => {
  it("uses defaults for nothing, nonsense and unknown values", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("not json")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"seconds":7,"order":"upwards"}')).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it("keeps saved choices, including the old way shuffle was saved", () => {
    const saved = { ...DEFAULT_SETTINGS, seconds: 30, videos: false };
    expect(parseSettings(JSON.stringify(saved))).toEqual(saved);
    expect(parseSettings('{"shuffle":true}').order).toBe("shuffled");
  });
});

describe("deck", () => {
  const ids = (list: Slide[]) => list.map((s) => s.id).join("");
  it("orders the slides and can leave videos out", () => {
    expect(ids(deck(slides, { videos: true, order: "oldest" }))).toBe("abc");
    expect(ids(deck(slides, { videos: true, order: "newest" }))).toBe("cba");
    expect(ids(deck(slides, { videos: false, order: "newest" }))).toBe("ca");
    expect(deck(slides, { videos: true, order: "shuffled" })).toHaveLength(3);
    expect(ids(slides)).toBe("abc");
  });
});

describe("runningTime", () => {
  it("rounds to something worth reading", () => {
    expect(runningTime(3, 5)).toBe("under a minute");
    expect(runningTime(65, 8)).toBe("about 9 min");
    expect(runningTime(450, 8)).toBe("about 1 hour");
    expect(runningTime(1200, 5)).toBe("about 1.5 hours");
  });
});
