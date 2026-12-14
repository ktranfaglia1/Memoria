import {
  INBOX_CAP_BYTES,
  inboxKey,
  newPhotoId,
  type UploadFile,
  type UploadSlot,
} from "@memoria/shared";
import { and, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { photos } from "./schema.ts";

/**
 * D1 allows at most 100 bound values in one statement, and a batch can name
 * up to 200 files, so lookups by hash or id go 50 at a time.
 */
const CHUNK = 50;

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    out.push(items.slice(i, i + CHUNK));
  }
  return out;
}

/** An upload that never finished stops counting toward the cap after this long. */
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

/** Bytes of originals in the R2 inbox, plus uploads started in the last day. */
export async function inboxBytes(db: Db, now = Date.now()): Promise<number> {
  const row = await db
    .select({ total: sql<number>`coalesce(sum(${photos.size}), 0)` })
    .from(photos)
    .where(
      or(
        eq(photos.originalInCloud, true),
        and(
          eq(photos.status, "pending"),
          gt(photos.createdAt, now - PENDING_TTL_MS),
        ),
      ),
    )
    .get();
  return row?.total ?? 0;
}

/**
 * Forgets uploads that were started but never finished (the page was closed or
 * the connection died) more than a day ago. Their R2 objects are removed too,
 * in case the bytes arrived but the row was never updated.
 */
export async function clearStalePending(
  db: Db,
  bucket: R2Bucket,
  now = Date.now(),
): Promise<number> {
  const stale = await db
    .select({ id: photos.id, multipartId: photos.multipartId })
    .from(photos)
    .where(
      and(
        eq(photos.status, "pending"),
        lt(photos.createdAt, now - PENDING_TTL_MS),
      ),
    )
    // With the status below, one statement's worth of bound values.
    .limit(CHUNK)
    .all();
  if (stale.length === 0) return 0;

  const ids = stale.map((row) => row.id);
  // Unfinished multipart uploads hold their parts until aborted.
  await Promise.all(
    stale
      .filter((row) => row.multipartId)
      .map((row) =>
        bucket
          .resumeMultipartUpload(inboxKey(row.id), row.multipartId!)
          .abort()
          .catch(() => {}),
      ),
  );
  await bucket.delete(ids.map(inboxKey));
  await db
    .delete(photos)
    .where(and(inArray(photos.id, ids), eq(photos.status, "pending")));
  return ids.length;
}

type ExistingPhoto = {
  id: string;
  sha256: string;
  status: string;
  /** In Recently deleted since then. */
  deletedAt?: number | null;
};

/**
 * Photos in Recently deleted that someone is uploading again: they come back,
 * so "Already in library" is true. (Otherwise the file would be skipped as a
 * duplicate and stay hidden, then be removed for good.)
 */
export function trashedDuplicates(
  files: UploadFile[],
  existing: ExistingPhoto[],
): string[] {
  const wanted = new Set(files.map((file) => file.sha256));
  return existing
    .filter(
      (row) =>
        wanted.has(row.sha256) &&
        row.status !== "pending" &&
        row.deletedAt != null,
    )
    .map((row) => row.id);
}

/**
 * Decides what happens to each file, without touching the database. Pure, so
 * it is unit tested on its own.
 * - Already in the library (any status but pending): duplicate.
 * - Pending from an earlier attempt: upload again into the same row.
 * - Repeated within the batch: duplicate.
 * - Would push the inbox past the cap: inbox_full.
 */
export function planUploads(
  files: UploadFile[],
  existing: ExistingPhoto[],
  currentInboxBytes: number,
  makeId: () => string = newPhotoId,
  cap = INBOX_CAP_BYTES,
): { slots: UploadSlot[]; newRows: (UploadFile & { id: string })[] } {
  const bySha = new Map(existing.map((row) => [row.sha256, row]));
  const seen = new Set<string>();
  const slots: UploadSlot[] = [];
  const newRows: (UploadFile & { id: string })[] = [];
  let bytes = currentInboxBytes;

  for (const file of files) {
    const { clientId } = file;
    if (seen.has(file.sha256)) {
      slots.push({ clientId, action: "duplicate" });
      continue;
    }
    seen.add(file.sha256);

    const row = bySha.get(file.sha256);
    if (row && row.status !== "pending") {
      slots.push({ clientId, action: "duplicate" });
    } else if (row) {
      slots.push({ clientId, action: "upload", photoId: row.id });
    } else if (bytes + file.size > cap) {
      slots.push({ clientId, action: "inbox_full" });
    } else {
      const id = makeId();
      bytes += file.size;
      newRows.push({ ...file, id });
      slots.push({ clientId, action: "upload", photoId: id });
    }
  }
  return { slots, newRows };
}

/** Plans the batch, records new photos as pending, and returns one slot per file. */
export async function createUploads(
  db: Db,
  userId: string,
  files: UploadFile[],
): Promise<UploadSlot[]> {
  const shas = [...new Set(files.map((f) => f.sha256))];
  const findExisting = async () =>
    (
      await Promise.all(
        chunks(shas).map((group) =>
          db
            .select({
              id: photos.id,
              sha256: photos.sha256,
              status: photos.status,
              deletedAt: photos.deletedAt,
            })
            .from(photos)
            .where(inArray(photos.sha256, group))
            .all(),
        ),
      )
    ).flat();

  const now = Date.now();
  const existing = await findExisting();
  const { slots, newRows } = planUploads(
    files,
    existing,
    await inboxBytes(db, now),
  );
  for (const group of chunks(trashedDuplicates(files, existing))) {
    await db
      .update(photos)
      .set({ deletedAt: null, deletedBy: null })
      .where(inArray(photos.id, group));
  }
  if (newRows.length === 0) return slots;

  const inserts = newRows.map((file) =>
    db
      .insert(photos)
      .values({
        id: file.id,
        sha256: file.sha256,
        size: file.size,
        contentType: file.contentType,
        originalName: file.name,
        uploadedBy: userId,
        status: "pending",
        takenAt: file.takenAt ?? null,
        createdAt: now,
      })
      // Someone else may have started the same photo a moment ago.
      .onConflictDoNothing({ target: photos.sha256 }),
  );
  await db.batch(inserts as [(typeof inserts)[number], ...typeof inserts]);

  // Use whichever row actually won for each hash.
  const winners = new Map(
    (await findExisting()).map((row) => [row.sha256, row]),
  );
  const shaByClientId = new Map(files.map((f) => [f.clientId, f.sha256]));
  return slots.map((slot) => {
    if (slot.action !== "upload") return slot;
    const winner = winners.get(shaByClientId.get(slot.clientId) ?? "");
    if (!winner) return { clientId: slot.clientId, action: "inbox_full" };
    if (winner.status !== "pending")
      return { clientId: slot.clientId, action: "duplicate" };
    return { ...slot, photoId: winner.id };
  });
}
