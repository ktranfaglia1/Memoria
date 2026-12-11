import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { libraryPath, type QueuedPhoto } from "@memoria/shared";
import type { AgentApi } from "./api.ts";

/** Reads the photo's "date taken" (ms since epoch), or null when it has none. */
export type ReadTakenAt = (
  path: string,
  contentType: string,
) => Promise<number | null>;

export type Log = (message: string) => void;

const TMP_DIR = ".memoria-tmp";

export async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path))
    hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Streams bytes to `path`, returning their SHA-256 and size. Flushed to disk before returning. */
export async function writeHashed(
  stream: AsyncIterable<Uint8Array>,
  path: string,
) {
  const hash = createHash("sha256");
  let size = 0;
  const file = await open(path, "w");
  try {
    for await (const chunk of stream) {
      hash.update(chunk);
      size += chunk.byteLength;
      await file.write(chunk);
    }
    await file.sync();
  } finally {
    await file.close();
  }
  return { sha256: hash.digest("hex"), size };
}

/** Bytes of a photo, written to the given temporary path. */
export type FetchOriginal = (
  tmpPath: string,
) => Promise<{ sha256: string; size: number }>;

/**
 * Saves one photo to the library and marks it archived. Safe to repeat: if a
 * crash happened after the file was saved, the next run finds the identical
 * file and only reports it. Never overwrites a different file.
 */
export async function savePhoto(
  api: Pick<AgentApi, "download" | "markArchived">,
  libraryDir: string,
  photo: QueuedPhoto,
  readTakenAt: ReadTakenAt,
): Promise<string> {
  return storeOriginal(
    api,
    libraryDir,
    photo,
    async (tmpPath) => writeHashed(await api.download(photo.id), tmpPath),
    readTakenAt,
  );
}

/**
 * Brings a photo's bytes in through `fetchOriginal`, checks their size and
 * SHA-256, files them under Photos/ by date taken, reads them back, writes
 * the sidecar, and marks the photo archived. `knownTakenAt` is the date the
 * server already has, used when the file itself has none.
 */
export async function storeOriginal(
  api: Pick<AgentApi, "markArchived">,
  libraryDir: string,
  photo: QueuedPhoto,
  fetchOriginal: FetchOriginal,
  readTakenAt: ReadTakenAt,
  knownTakenAt: number | null = null,
): Promise<string> {
  const tmpDir = join(libraryDir, TMP_DIR);
  await mkdir(tmpDir, { recursive: true });
  const tmpPath = join(tmpDir, `${photo.id}.part`);

  try {
    const received = await fetchOriginal(tmpPath);
    if (received.size !== photo.size || received.sha256 !== photo.sha256) {
      throw new Error(
        `${photo.id}: the file doesn't match its hash; will retry`,
      );
    }

    const takenAt =
      (await readTakenAt(tmpPath, photo.contentType).catch(() => null)) ??
      knownTakenAt;
    const drivePath = libraryPath(
      new Date(takenAt ?? photo.uploadedAt),
      photo.id,
      photo.contentType,
    );
    const finalPath = join(libraryDir, ...drivePath.split("/"));

    if (await exists(finalPath)) {
      if ((await sha256OfFile(finalPath)) !== photo.sha256) {
        throw new Error(
          `${drivePath} already exists with different contents; not overwriting`,
        );
      }
      await rm(tmpPath, { force: true });
    } else {
      await mkdir(dirname(finalPath), { recursive: true });
      await rename(tmpPath, finalPath);
      // Read it back from the drive: the hash must still match.
      if ((await sha256OfFile(finalPath)) !== photo.sha256) {
        await rm(finalPath, { force: true });
        throw new Error(
          `${drivePath} failed verification after saving; will retry`,
        );
      }
    }

    const sidecar = {
      id: photo.id,
      sha256: photo.sha256,
      size: photo.size,
      contentType: photo.contentType,
      originalName: photo.originalName,
      uploadedAt: new Date(photo.uploadedAt).toISOString(),
      takenAt: takenAt === null ? null : new Date(takenAt).toISOString(),
    };
    const sidecarTmp = join(tmpDir, `${photo.id}.json.part`);
    await writeFile(sidecarTmp, `${JSON.stringify(sidecar, null, 2)}\n`);
    await rename(sidecarTmp, `${finalPath}.json`);

    await api.markArchived(photo.id, {
      sha256: photo.sha256,
      drivePath,
      takenAt,
    });
    return drivePath;
  } finally {
    await rm(tmpPath, { force: true });
  }
}

export interface SyncResult {
  saved: number;
  failed: number;
  failures: { photoId: string; message: string }[];
}

/** Saves everything in the queue. A photo that fails is retried on the next run. */
export async function syncOnce(
  api: AgentApi,
  libraryDir: string,
  readTakenAt: ReadTakenAt,
  log: Log = console.log,
): Promise<SyncResult> {
  const failures: SyncResult["failures"] = [];
  // Each photo is tried at most once per run, so a stuck one can't loop forever.
  const triedIds = new Set<string>();
  let saved = 0;

  for (;;) {
    const queue = (await api.queue()).filter(
      (photo) => !triedIds.has(photo.id),
    );
    if (queue.length === 0) break;

    for (const photo of queue) {
      triedIds.add(photo.id);
      try {
        const path = await savePhoto(api, libraryDir, photo, readTakenAt);
        saved++;
        log(`saved ${path}`);
      } catch (error) {
        const message = (error as Error).message;
        failures.push({ photoId: photo.id, message });
        log(`failed ${photo.id}: ${message}`);
      }
    }
  }
  return { saved, failed: failures.length, failures };
}

/** Where originals of photos removed from Memoria go, next to Photos. */
export const REMOVED_DIR = "Removed from Memoria";

/** A drive path the server may name: Photos/..., no "..", no absolute paths. */
export function isLibraryPath(drivePath: string): boolean {
  const parts = drivePath.split("/");
  return (
    parts[0] === "Photos" &&
    parts.length >= 2 &&
    parts.every((part) => part !== "" && part !== "." && part !== "..") &&
    !/[\\:]/.test(drivePath)
  );
}

/** `path`, or `name (2).ext`, `name (3).ext`... if that is taken. */
async function freePath(path: string): Promise<string> {
  if (!(await exists(path))) return path;
  const ext = extname(path);
  const base = path.slice(0, path.length - ext.length);
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})${ext}`;
    if (!(await exists(candidate))) return candidate;
  }
}

/**
 * Moves originals of photos removed from Memoria into REMOVED_DIR (keeping
 * their Photos/YYYY/... path), with their sidecars. Never deletes or
 * overwrites a file. Returns how many were handled; a failure is retried on
 * the next run.
 */
export async function moveRemoved(
  api: AgentApi,
  libraryDir: string,
  log: Log = console.log,
): Promise<number> {
  const confirmed: string[] = [];
  for (const { photoId, drivePath } of await api.removals()) {
    if (!isLibraryPath(drivePath)) {
      log(`skipped removal ${photoId}: unexpected path ${drivePath}`);
      continue;
    }
    const parts = drivePath.split("/");
    const source = join(libraryDir, ...parts);
    try {
      if (await exists(source)) {
        const target = await freePath(join(libraryDir, REMOVED_DIR, ...parts));
        await mkdir(dirname(target), { recursive: true });
        await rename(source, target);
        if (await exists(`${source}.json`)) {
          await rename(`${source}.json`, `${target}.json`);
        }
        log(`moved ${drivePath} to ${REMOVED_DIR}`);
      }
      // Already gone (moved by hand, or never saved): nothing left to do.
      confirmed.push(photoId);
    } catch (error) {
      log(`failed to move ${drivePath}: ${(error as Error).message}`);
    }
  }
  if (confirmed.length > 0) await api.confirmRemovals(confirmed);
  return confirmed.length;
}
