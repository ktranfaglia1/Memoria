import { describe, expect, it } from "vitest";
import { sampleActivity, seasonOf } from "./demo-activity.ts";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 16, 12);
const family = ["maya", "daniel", "nana", "leo"];
const photos = Array.from({ length: 27 }, (_, i) => ({
  id: `photo${i}`,
  date: now - i * 10 * DAY,
}));

describe("seasonOf", () => {
  it("names the season, with one name for a winter across New Year", () => {
    expect(seasonOf(Date.UTC(2026, 2, 1))).toBe("Spring 2026");
    expect(seasonOf(Date.UTC(2026, 7, 31))).toBe("Summer 2026");
    expect(seasonOf(Date.UTC(2026, 10, 30))).toBe("Fall 2026");
    expect(seasonOf(Date.UTC(2026, 11, 1))).toBe("Winter 2026–27");
    expect(seasonOf(Date.UTC(2027, 1, 1))).toBe("Winter 2026–27");
  });
});

describe("sampleActivity", () => {
  it("makes albums by season, and Mnemosyne's picks", () => {
    const { albums } = sampleActivity(photos, family, now);
    expect(albums.map((a) => [a.name, a.ids.length])).toEqual([
      ["Fall 2026", 9],
      ["Summer 2026", 9],
      ["Spring 2026", 7],
      ["Mnemosyne's picks", 8],
    ]);
    for (const album of albums)
      expect(new Set(album.ids).size).toBe(album.ids.length);
  });

  it("hearts some photos and comments on a few of those", () => {
    const { hearts, comments } = sampleActivity(photos, family, now);
    expect(hearts).toHaveLength(7);
    const loved = new Set(hearts.map((h) => h.photoId));
    expect(loved.size).toBe(7);
    expect(comments.every((c) => loved.has(c.photoId))).toBe(true);
  });

  it("has one person add each month's photos together", () => {
    const { uploads } = sampleActivity(photos, family, now);
    expect(uploads.flatMap((u) => u.ids)).toHaveLength(photos.length);
    expect(uploads.every((u) => u.at <= now)).toBe(true);
    // The next month's are someone else's.
    expect(uploads[1]!.by).not.toBe(uploads[0]!.by);
    const monthOf = new Map(
      photos.map((p) => [p.id, new Date(p.date).toISOString().slice(0, 7)]),
    );
    for (const upload of uploads) {
      expect(new Set(upload.ids.map((id) => monthOf.get(id))).size).toBe(1);
    }
  });

  it("dates nothing in the future, and keeps replies in order", () => {
    const { albums, hearts, comments } = sampleActivity(photos, family, now);
    for (const { at } of [...albums, ...hearts, ...comments])
      expect(at).toBeLessThanOrEqual(now);
    const first = comments.filter((c) => c.photoId === comments[0]!.photoId);
    expect(first.length).toBeGreaterThan(1);
    expect(first.map((c) => c.at)).toEqual(
      [...first.map((c) => c.at)].sort((a, b) => a - b),
    );
    expect(new Set(first.map((c) => c.at)).size).toBe(first.length);
  });

  it("copes with hardly any photos", () => {
    expect(sampleActivity([], family, now)).toEqual({
      uploads: [],
      albums: [],
      hearts: [],
      comments: [],
    });
    const one = sampleActivity(photos.slice(0, 1), family, now);
    expect(one.albums).toEqual([]);
    expect(one.hearts).toHaveLength(1);
  });
});
