import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, distinctNames, zip } from "./zip.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("crc32", () => {
  it("matches the standard, whole or in pieces", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
    expect(crc32(bytes("6789"), crc32(bytes("12345")))).toBe(0xcbf43926);
  });
});

describe("distinctNames", () => {
  it("numbers repeats and drops what a file name can't have", () => {
    expect(distinctNames(["a.jpg", "A.jpg", "a.jpg", "x/y.png", ""])).toEqual([
      "a.jpg",
      "A (2).jpg",
      "a (3).jpg",
      "x_y.png",
      "photo",
    ]);
  });
});

describe("zip", () => {
  it("opens elsewhere, with every file as it was", async () => {
    const files = [
      new File(["hello"], "Été.txt", {
        lastModified: new Date(2019, 6, 4, 10, 30).getTime(),
      }),
      new File([new Uint8Array(70_000).fill(7)], "b.bin", { lastModified: 0 }),
    ];
    const dir = mkdtempSync(join(tmpdir(), "memoria-zip-"));
    try {
      const path = join(dir, "t.zip");
      const made = await zip(files);
      writeFileSync(path, new Uint8Array(await made.arrayBuffer()));
      // Python's zipfile checks the structure and every CRC.
      const script = `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None
print([(i.filename,i.file_size,i.date_time[:5]) for i in z.infolist()])`;
      const out = execFileSync("python3", ["-c", script, path], {
        encoding: "utf8",
        env: { ...process.env, PYTHONIOENCODING: "utf8" },
      });
      expect(out.trim()).toBe(
        "[('Été.txt', 5, (2019, 7, 4, 10, 30)), ('b.bin', 70000, (1980, 1, 1, 0, 0))]",
      );
      expect(readFileSync(path).includes("hello")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
