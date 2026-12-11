import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_PHOTO_BYTES, UPLOAD_PART_BYTES } from "@memoria/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  restoreOriginal,
  type RestoreApi,
  type RestoreCommand,
} from "./restore.ts";

const ID = "abcdefghijklmnop";
const sha = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

class FakeApi implements RestoreApi {
  whole: Uint8Array | null = null;
  parts = new Map<number, Uint8Array>();
  completed: { partNumber: number; etag: string }[] | null = null;
  failNextPart = 0;
  alreadyThere = false;

  async putOriginal(_id: string, bytes: Uint8Array) {
    this.whole = bytes;
  }
  async startOriginalParts() {
    return this.alreadyThere ? null : { partCount: 2 };
  }
  async putOriginalPart(_id: string, n: number, bytes: Uint8Array) {
    if (this.failNextPart > 0) {
      this.failNextPart--;
      throw new Error("connection reset");
    }
    this.parts.set(n, bytes);
    return `etag-${n}`;
  }
  async completeOriginalParts(
    _id: string,
    parts: { partNumber: number; etag: string }[],
  ) {
    this.completed = parts;
  }
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "memoria-restore-"));
  await mkdir(join(dir, "Photos", "2024"), { recursive: true });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function saved(data: Uint8Array, name = `2024-07-04_${ID}.jpg`) {
  const drivePath = `Photos/2024/${name}`;
  await writeFile(join(dir, "Photos", "2024", name), data);
  const command: RestoreCommand = {
    type: "restore",
    photoId: ID,
    drivePath,
    sha256: sha(data),
    size: data.byteLength,
  };
  return command;
}

const log = () => {};

describe("restoreOriginal", () => {
  it("sends a small original in one request", async () => {
    const data = new TextEncoder().encode("a photo");
    const api = new FakeApi();
    await restoreOriginal(api, dir, await saved(data), log);
    expect(api.whole).toEqual(data);
  });

  it("sends a large original in parts, retrying a failed part", async () => {
    const data = new Uint8Array(MAX_PHOTO_BYTES + 1);
    data[0] = 1;
    data[UPLOAD_PART_BYTES] = 2;
    data[data.length - 1] = 3;
    const api = new FakeApi();
    api.failNextPart = 1;
    await restoreOriginal(api, dir, await saved(data), log);
    expect(api.parts.get(1)?.length).toBe(UPLOAD_PART_BYTES);
    expect(api.parts.get(2)?.[0]).toBe(2);
    expect(api.parts.get(2)?.at(-1)).toBe(3);
    expect(api.completed).toEqual([
      { partNumber: 1, etag: "etag-1" },
      { partNumber: 2, etag: "etag-2" },
    ]);
  });

  it("does nothing more when the server already has it", async () => {
    const data = new Uint8Array(MAX_PHOTO_BYTES + 1);
    const api = new FakeApi();
    api.alreadyThere = true;
    await restoreOriginal(api, dir, await saved(data), log);
    expect(api.parts.size).toBe(0);
    expect(api.completed).toBeNull();
  });

  it("refuses a file that no longer matches", async () => {
    const command = await saved(new TextEncoder().encode("a photo"));
    await writeFile(
      join(dir, ...command.drivePath.split("/")),
      "edited on the PC",
    );
    const api = new FakeApi();
    await expect(restoreOriginal(api, dir, command, log)).rejects.toThrow(
      "doesn't match",
    );
    expect(api.whole).toBeNull();
  });

  it("refuses a missing file or an unexpected path", async () => {
    const command = await saved(new TextEncoder().encode("a photo"));
    const api = new FakeApi();
    await expect(
      restoreOriginal(
        api,
        dir,
        { ...command, drivePath: `Photos/2023/2023-01-01_${ID}.jpg` },
        log,
      ),
    ).rejects.toThrow("isn't on the PC's drive");
    await expect(
      restoreOriginal(
        api,
        dir,
        { ...command, drivePath: `../secrets_${ID}.jpg` },
        log,
      ),
    ).rejects.toThrow("unexpected path");
    await expect(
      restoreOriginal(
        api,
        dir,
        { ...command, drivePath: "Photos/2024/someone-else.jpg" },
        log,
      ),
    ).rejects.toThrow("unexpected path");
  });
});
