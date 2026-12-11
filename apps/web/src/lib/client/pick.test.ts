import { describe, expect, it } from "vitest";
import { filesFromEntries, sortPicked } from "./pick.ts";

const file = (name: string, type = "") => new File(["x"], name, { type });

/** A stand-in for the browser's FileSystemEntry tree. */
type Fake = { name: string; children?: Fake[] };

function entry(fake: Fake, batchSize = 2): FileSystemEntry {
  if (!fake.children) {
    return {
      isFile: true,
      isDirectory: false,
      name: fake.name,
      file: (ok: (f: File) => void) => ok(file(fake.name)),
    } as unknown as FileSystemEntry;
  }
  const children = fake.children.map((child) => entry(child, batchSize));
  return {
    isFile: false,
    isDirectory: true,
    name: fake.name,
    createReader: () => {
      let next = 0;
      // Like browsers, hand children out a few at a time, then an empty batch.
      return {
        readEntries: (ok: (batch: FileSystemEntry[]) => void) => {
          ok(children.slice(next, next + batchSize));
          next += batchSize;
        },
      };
    },
  } as unknown as FileSystemEntry;
}

describe("filesFromEntries", () => {
  it("walks nested folders and reads every batch of entries", async () => {
    const picked = await filesFromEntries([
      entry({
        name: "Takeout",
        children: [
          { name: "a.jpg" },
          { name: "b.jpg" },
          { name: "c.jpg" },
          {
            name: "Album",
            children: [{ name: "d.heic" }, { name: "e.mov" }],
          },
          { name: "Empty", children: [] },
        ],
      }),
      entry({ name: "loose.png" }),
    ]);
    expect(picked.fromFolder).toBe(true);
    expect(picked.files.map((f) => f.name).sort()).toEqual([
      "a.jpg",
      "b.jpg",
      "c.jpg",
      "d.heic",
      "e.mov",
      "loose.png",
    ]);
  });

  it("knows when only files were dropped", async () => {
    const picked = await filesFromEntries([entry({ name: "a.jpg" })]);
    expect(picked.fromFolder).toBe(false);
    expect(picked.files).toHaveLength(1);
  });
});

describe("sortPicked", () => {
  const files = [
    file("IMG_0001.HEIC"),
    file("IMG_0001.HEIC.json", "application/json"),
    file("IMG_0001.AAE"),
    file("._IMG_0002.JPG", "image/jpeg"),
    file("Thumbs.db"),
    file("clip.mov", "video/quicktime"),
  ];

  it("quietly leaves out files from folders that aren't photos or videos", () => {
    const sorted = sortPicked({ files, fromFolder: true });
    expect(sorted.files.map((f) => f.name)).toEqual([
      "IMG_0001.HEIC",
      "clip.mov",
    ]);
    expect(sorted.ignored).toBe(4);
  });

  it("keeps everything chosen by hand, so each skip is explained", () => {
    expect(sortPicked({ files, fromFolder: false })).toEqual({
      files,
      ignored: 0,
    });
  });
});
