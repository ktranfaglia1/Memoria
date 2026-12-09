import {
  RESTORE_HOURS,
  inboxKey,
  needsParts,
  type LiveCommand,
} from "@memoria/shared";
import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import type { Db } from "./db.ts";
import { photos } from "./schema.ts";

/**
 * Originals that live only on the home PC can be brought back on request:
 * the site asks the PC over its live connection, the agent uploads the file
 * (checked against its SHA-256 first), and it stays in the cloud for a day
 * so it can be viewed, played or downloaded. The daily cron then removes it
 * again. The PC's copy is never touched.
 */

export type RestoreCheck =
  | { state: "ready" }
  | { state: "not_found" }
  | { state: "needed"; command: Extract<LiveCommand, { type: "restore" }> };

/** Whether a photo's original needs bringing back, and the PC's instructions. */
export async function restoreCheck(db: Db, id: string): Promise<RestoreCheck> {
  const photo = await db
    .select({
      id: photos.id,
      status: photos.status,
      originalInCloud: photos.originalInCloud,
      drivePath: photos.drivePath,
      sha256: photos.sha256,
      size: photos.size,
    })
    .from(photos)
    .where(and(eq(photos.id, id), isNull(photos.deletedAt)))
    .get();
  if (!photo || photo.status === "pending") return { state: "not_found" };
  if (photo.originalInCloud) return { state: "ready" };
  if (photo.status !== "on_drive" || !photo.drivePath) {
    return { state: "not_found" };
  }
  return {
    state: "needed",
    command: {
      type: "restore",
      photoId: photo.id,
      drivePath: photo.drivePath,
      sha256: photo.sha256,
      size: photo.size,
    },
  };
}

/**
 * Stores an original the PC sent in one request (files up to MAX_PHOTO_BYTES;
 * larger ones use the parts flow in multipart.ts). R2 checks the SHA-256.
 */
export async function putRestored(
  db: Db,
  bucket: R2Bucket,
  id: string,
  body: ReadableStream<Uint8Array>,
  length: number,
): Promise<"ok" | "not_found" | "bad_length" | "use_parts" | "bad_hash"> {
  const photo = await db
    .select({
      size: photos.size,
      sha256: photos.sha256,
      contentType: photos.contentType,
      status: photos.status,
      originalInCloud: photos.originalInCloud,
      deletedAt: photos.deletedAt,
    })
    .from(photos)
    .where(eq(photos.id, id))
    .get();
  if (!photo || photo.status !== "on_drive" || photo.deletedAt !== null) {
    return "not_found";
  }
  if (photo.originalInCloud) return "ok";
  if (needsParts(photo.size)) return "use_parts";
  if (length !== photo.size) return "bad_length";
  try {
    await bucket.put(
      inboxKey(id),
      body.pipeThrough(new FixedLengthStream(photo.size)),
      {
        httpMetadata: { contentType: photo.contentType },
        sha256: photo.sha256,
      },
    );
  } catch {
    return "bad_hash";
  }
  await db
    .update(photos)
    .set({ originalInCloud: true, restoredAt: Date.now() })
    .where(
      and(
        eq(photos.id, id),
        eq(photos.status, "on_drive"),
        eq(photos.originalInCloud, false),
      ),
    );
  return "ok";
}

/**
 * Removes originals brought back more than RESTORE_HOURS ago. Only photos
 * whose backup is confirmed and that have their thumbnail and preview lose
 * their cloud copy; any other just stops counting as restored (a later
 * backup removes it once its previews exist).
 */
export async function expireRestored(
  db: Db,
  bucket: R2Bucket,
  now: number,
): Promise<number> {
  const expired = await db
    .select({
      id: photos.id,
      backedUpAt: photos.backedUpAt,
      hasThumb: photos.hasThumb,
      hasPreview: photos.hasPreview,
    })
    .from(photos)
    .where(
      and(
        isNotNull(photos.restoredAt),
        lt(photos.restoredAt, now - RESTORE_HOURS * 60 * 60 * 1000),
      ),
    )
    .all();
  let removed = 0;
  for (const photo of expired) {
    const removable =
      photo.backedUpAt !== null && photo.hasThumb && photo.hasPreview;
    if (removable) {
      // Row first: if the delete then fails, the object is just stray.
      await db
        .update(photos)
        .set({ originalInCloud: false, restoredAt: null })
        .where(eq(photos.id, photo.id));
      await bucket.delete(inboxKey(photo.id));
      removed++;
    } else {
      await db
        .update(photos)
        .set({ restoredAt: null })
        .where(eq(photos.id, photo.id));
    }
  }
  return removed;
}
