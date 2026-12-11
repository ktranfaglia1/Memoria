import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArchivedRequest, QueuedImport } from "@memoria/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importOnce, importSource, type ImportApi } from "./imports.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const sha = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

class FakeApi implements ImportApi {
  queued = new Map<string, QueuedImport>();
  archived: { id: string; body: ArchivedRequest }[] = [];
  async imports() {
    return [...this.queued.values()];
  }
  async markArchived(id: string, body: ArchivedRequest) {
    this.archived.push({ id, body });
    this.queued.delete(id);
  }
}

let dir: string;
let importDir: string;
let libraryDir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "memoria-import-"));
  importDir = join(dir, "Memoria_Import");
  libraryDir = join(dir, "library");
  await mkdir(join(importDir, "Takeout", "Google Photos", "Beach 2019"), {
    recursive: true,
  });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function exportFile(relative: string, data: Uint8Array) {
  const path = join(importDir, ...relative.split("/"));
  await writeFile(path, data);
  return path;
}

function queued(
  id: string,
  data: Uint8Array,
  importPath: string,
  takenAt: number | null = null,
): QueuedImport {
  return {
    id,
    sha256: sha(data),
    size: data.byteLength,
    contentType: "image/jpeg",
    originalName: "IMG_0001.JPG",
    uploadedAt: new Date(2026, 11, 11, 12).getTime(),
    importPath,
    takenAt,
  };
}

const noDate = async () => null;
const silent = () => {};

describe("importSource", () => {
  it("finds a file when the import folder itself was chosen", async () => {
    const path = await exportFile("Takeout/a.jpg", bytes("a"));
    expect(await importSource(importDir, "Memoria_Import/Takeout/a.jpg")).toBe(
      path,
    );
  });

  it("finds a file when a folder inside it was chosen", async () => {
    const path = await exportFile("Takeout/a.jpg", bytes("a"));
    expect(await importSource(importDir, "Takeout/a.jpg")).toBe(path);
  });

  it("says so when the file isn't there", async () => {
    await expect(
      importSource(importDir, "Memoria_Import/Takeout/gone.jpg"),
    ).rejects.toThrow("isn't in the import folder");
  });

  it("refuses paths and links that lead outside the import folder", async () => {
    await writeFile(join(dir, "secret.jpg"), "s");
    await symlink(join(dir, "secret.jpg"), join(importDir, "link.jpg"));
    await expect(
      importSource(importDir, "Memoria_Import/link.jpg"),
    ).rejects.toThrow("outside the import folder");
    await expect(
      importSource(importDir, "Memoria_Import/../secret.jpg"),
    ).rejects.toThrow("unexpected import path");
  });
});

describe("importOnce", () => {
  it("copies into the library, keeps the export untouched, and uses the known date", async () => {
    const data = bytes("beach photo");
    const source = await exportFile(
      "Takeout/Google Photos/Beach 2019/IMG_0001.JPG",
      data,
    );
    const before = await stat(source);
    const api = new FakeApi();
    const takenAt = new Date(2019, 6, 4, 10).getTime();
    api.queued.set(
      "aaaaaaaaaaaaaaaa",
      queued(
        "aaaaaaaaaaaaaaaa",
        data,
        "Memoria_Import/Takeout/Google Photos/Beach 2019/IMG_0001.JPG",
        takenAt,
      ),
    );

    const result = await importOnce(api, libraryDir, importDir, noDate, silent);

    expect(result).toEqual({ saved: 1, failed: 0, failures: [] });
    const drivePath = "Photos/2019/2019-07-04_aaaaaaaaaaaaaaaa.jpg";
    expect(api.archived).toEqual([
      {
        id: "aaaaaaaaaaaaaaaa",
        body: { sha256: sha(data), drivePath, takenAt },
      },
    ]);
    expect(await readFile(join(libraryDir, drivePath))).toEqual(
      Buffer.from(data),
    );
    const sidecar = JSON.parse(
      await readFile(join(libraryDir, `${drivePath}.json`), "utf8"),
    ) as { takenAt: string };
    expect(sidecar.takenAt).toBe(new Date(takenAt).toISOString());
    // The export is only read.
    expect(await readFile(source)).toEqual(Buffer.from(data));
    expect((await stat(source)).mtimeMs).toBe(before.mtimeMs);
  });

  it("prefers the file's own date taken", async () => {
    const data = bytes("x");
    await exportFile("Takeout/x.jpg", data);
    const api = new FakeApi();
    api.queued.set(
      "bbbbbbbbbbbbbbbb",
      queued("bbbbbbbbbbbbbbbb", data, "Takeout/x.jpg", Date.UTC(2001, 0, 1)),
    );
    const exif = async () => new Date(2015, 1, 2, 12).getTime();
    await importOnce(api, libraryDir, importDir, exif, silent);
    expect(api.archived[0]!.body.drivePath).toMatch(
      /^Photos\/2015\/2015-02-02_/,
    );
  });

  it("keeps a photo waiting when its file changed or is missing", async () => {
    await exportFile("Takeout/changed.jpg", bytes("edited later"));
    const api = new FakeApi();
    api.queued.set(
      "cccccccccccccccc",
      queued("cccccccccccccccc", bytes("original"), "Takeout/changed.jpg"),
    );
    api.queued.set(
      "dddddddddddddddd",
      queued("dddddddddddddddd", bytes("m"), "Takeout/missing.jpg"),
    );

    const result = await importOnce(api, libraryDir, importDir, noDate, silent);

    expect(result.saved).toBe(0);
    expect(result.failures.map((f) => f.photoId)).toEqual([
      "cccccccccccccccc",
      "dddddddddddddddd",
    ]);
    expect(result.failures[0]!.message).toContain("doesn't match its hash");
    expect(result.failures[1]!.message).toContain("isn't in the import folder");
    expect(api.archived).toEqual([]);
    expect(api.queued.size).toBe(2);
  });

  it("reports once when importDir isn't set", async () => {
    const api = new FakeApi();
    api.queued.set(
      "eeeeeeeeeeeeeeee",
      queued("eeeeeeeeeeeeeeee", bytes("e"), "Takeout/e.jpg"),
    );
    const result = await importOnce(api, libraryDir, undefined, noDate, silent);
    expect(result.failed).toBe(1);
    expect(result.failures[0]!.message).toContain("importDir isn't set");
  });
});
