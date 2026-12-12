import { describe, expect, it } from "vitest";
import {
  BATCH_GAP_MS,
  describeBatch,
  groupBatches,
  type RecentPhoto,
} from "./batches.ts";

const MIN = 60 * 1000;
let next = 0;
const photo = (
  addedAt: number,
  uploaderId: string | null,
  isVideo = false,
): RecentPhoto => ({
  id: `p${next++}`,
  rotation: 0,
  isVideo,
  addedAt,
  uploaderId,
  uploaderName: uploaderId && `Name ${uploaderId}`,
});

describe("groupBatches", () => {
  it("joins one person's photos until a long pause or someone else", () => {
    const t = 1_000_000_000;
    const batches = groupBatches(
      [
        photo(t, "a"),
        photo(t - 5 * MIN, "a"),
        photo(t - 10 * MIN, "b"),
        photo(t - 11 * MIN, "b"),
        photo(t - 11 * MIN - BATCH_GAP_MS - 1, "b"),
      ],
      { complete: true },
    );
    expect(batches.map((b) => [b.uploaderId, b.count, b.more])).toEqual([
      ["a", 2, false],
      ["b", 2, false],
      ["b", 1, false],
    ]);
    expect(batches[0]!.addedAt).toBe(t);
  });

  it("caps the thumbnails and the number of batches", () => {
    const t = 1_000_000_000;
    const many = Array.from({ length: 10 }, (_, i) => photo(t - i * MIN, "a"));
    const others = ["b", "c", "d"].map((id, i) =>
      photo(t - (20 + i) * MIN, id),
    );
    const batches = groupBatches([...many, ...others], {
      shown: 4,
      limit: 2,
      complete: true,
    });
    expect(batches).toHaveLength(2);
    expect(batches[0]!.count).toBe(10);
    expect(batches[0]!.shown).toHaveLength(4);
  });

  it("marks the last batch open-ended when more photos weren't read", () => {
    const t = 1_000_000_000;
    const batches = groupBatches([photo(t, "a"), photo(t - MIN, "a")]);
    expect(batches[0]!.more).toBe(true);
  });

  it("is empty for an empty library", () => {
    expect(groupBatches([], { complete: true })).toEqual([]);
  });
});

describe("describeBatch", () => {
  const batch = (count: number, videos: number, more = false) => ({
    uploaderId: "a",
    uploaderName: "A",
    addedAt: 0,
    count,
    videos,
    more,
    shown: [],
  });
  it("names photos, videos, or both", () => {
    expect(describeBatch(batch(1, 0))).toBe("1 photo");
    expect(describeBatch(batch(12, 0))).toBe("12 photos");
    expect(describeBatch(batch(1, 1))).toBe("1 video");
    expect(describeBatch(batch(3, 1))).toBe("3 photos and videos");
    expect(describeBatch(batch(200, 0, true))).toBe("200+ photos");
  });
});
