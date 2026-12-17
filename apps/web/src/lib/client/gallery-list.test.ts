import { describe, expect, it } from "vitest";
import type { GalleryPhoto } from "@memoria/shared";
import { withRange } from "./drag-select.ts";
import { mergeLatest } from "./gallery-list.ts";

const photo = (id: string, date: number) => ({ id, date }) as GalleryPhoto;
const ids = (list: GalleryPhoto[]) => list.map((p) => p.id).join("");

describe("mergeLatest", () => {
  const shown = [photo("e", 5), photo("d", 4), photo("c", 3), photo("b", 2)];

  it("adds new photos, drops deleted ones and keeps what's further down", () => {
    const merged = mergeLatest(shown, {
      photos: [photo("f", 6), photo("e", 5), photo("c", 3)],
      nextCursor: "3_c",
    });
    expect(ids(merged.photos)).toBe("fecb");
    expect(merged.cursor).toBeUndefined();
  });

  it("starts over when the page reaches past everything shown", () => {
    const merged = mergeLatest([photo("e", 5)], {
      photos: [photo("f", 6), photo("e", 5), photo("a", 1)],
      nextCursor: "1_a",
    });
    expect(ids(merged.photos)).toBe("fea");
    expect(merged.cursor).toBe("1_a");
  });

  it("is the page itself when that's all there is", () => {
    const merged = mergeLatest(shown, { photos: [], nextCursor: null });
    expect(merged).toEqual({ photos: [], cursor: null });
  });
});

describe("withRange", () => {
  const order = ["a", "b", "c", "d", "e"];
  const range = (
    base: string[],
    anchor: string,
    current: string,
    on: boolean,
  ) =>
    [...withRange(new Set(base), order, anchor, current, on)].sort().join("");

  it("selects everything between, in either direction", () => {
    expect(range([], "b", "d", true)).toBe("bcd");
    expect(range(["a"], "d", "b", true)).toBe("abcd");
  });
  it("unselects when the first one was selected", () => {
    expect(range(order, "b", "c", false)).toBe("ade");
  });
  it("leaves the selection alone when a photo is gone", () => {
    expect(range(["a"], "x", "c", true)).toBe("a");
  });
});
