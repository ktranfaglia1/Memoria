import { describe, expect, it } from "vitest";
import type { GalleryPhoto } from "@memoria/shared";
import { withRange } from "./drag-select.ts";
import { mergeLatest, replaced } from "./gallery-list.ts";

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

describe("replaced", () => {
  const shown = [photo("e", 5), photo("d", 4), photo("c", 3), photo("b", 2)];
  const now = (...list: GalleryPhoto[]) => new Map(list.map((p) => [p.id, p]));

  it("moves a photo to where its new date belongs", () => {
    expect(ids(replaced(shown, now(photo("b", 4.5)), null, null))).toBe("ebdc");
  });

  it("drops one that belongs past the end of what's loaded", () => {
    expect(ids(replaced(shown, now(photo("e", 1)), "2_b", null))).toBe("dcb");
    expect(ids(replaced(shown, now(photo("e", 1)), null, null))).toBe("dcbe");
    expect(ids(replaced(shown, now(photo("b", 9)), null, "5_e"))).toBe("edc");
  });
});
