import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  needsParts,
  partCount,
  partRange,
  type LiveCommand,
} from "@memoria/shared";
import { isLibraryPath, sha256OfFile, type Log } from "./sync.ts";

/** What restoring needs from the server. A fake implements it in tests. */
export interface RestoreApi {
  /** Sends a whole original (up to MAX_PHOTO_BYTES). */
  putOriginal(id: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Starts a parts upload; null if the server already has the original. */
  startOriginalParts(id: string): Promise<{ partCount: number } | null>;
  putOriginalPart(
    id: string,
    n: number,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<string>;
  completeOriginalParts(
    id: string,
    parts: { partNumber: number; etag: string }[],
  ): Promise<void>;
}

export type RestoreCommand = Extract<LiveCommand, { type: "restore" }>;

const PART_ATTEMPTS = 3;

async function readSlice(path: string, start: number, end: number) {
  const file = await open(path, "r");
  try {
    const bytes = new Uint8Array(end - start);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        start + offset,
      );
      if (bytesRead === 0) throw new Error("file ended early");
      offset += bytesRead;
    }
    return bytes;
  } finally {
    await file.close();
  }
}

async function withRetries<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= PART_ATTEMPTS) throw error;
    }
  }
}

/**
 * Uploads an original from the library drive because someone asked to view
 * it. The file is only read, and only sent if its size and SHA-256 still
 * match what was saved. Throws with a short reason on failure.
 */
export async function restoreOriginal(
  api: RestoreApi,
  libraryDir: string,
  command: RestoreCommand,
  log: Log,
): Promise<void> {
  const { photoId, drivePath, sha256, size } = command;
  if (!isLibraryPath(drivePath) || !drivePath.includes(`_${photoId}.`)) {
    throw new Error("unexpected path");
  }
  const path = join(libraryDir, ...drivePath.split("/"));
  let actual;
  try {
    actual = await stat(path);
  } catch {
    throw new Error("the file isn't on the PC's drive");
  }
  if (actual.size !== size || (await sha256OfFile(path)) !== sha256) {
    throw new Error("the file on the PC doesn't match the original");
  }

  if (!needsParts(size)) {
    const bytes = await readSlice(path, 0, size);
    await withRetries(() => api.putOriginal(photoId, bytes));
    log(`restored ${drivePath}`);
    return;
  }

  const started = await api.startOriginalParts(photoId);
  if (!started) return;
  const count = partCount(size);
  if (started.partCount !== count) throw new Error("part count mismatch");
  const parts: { partNumber: number; etag: string }[] = [];
  for (let n = 1; n <= count; n++) {
    const range = partRange(size, n)!;
    const bytes = await readSlice(path, range.start, range.end);
    const etag = await withRetries(() =>
      api.putOriginalPart(photoId, n, bytes),
    );
    parts.push({ partNumber: n, etag });
  }
  await api.completeOriginalParts(photoId, parts);
  log(`restored ${drivePath} (${count} parts)`);
}
