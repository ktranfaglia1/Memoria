import {
  UPLOAD_PART_BYTES,
  inboxKey,
  needsParts,
  partCount,
  partRange,
  type MultipartStart,
} from "@memoria/shared";
import { and, eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { photos } from "./schema.ts";

/**
 * Large videos go to R2 in parts, because a Worker request body can't exceed
 * 100 MB on the free plan. R2 can't check a SHA-256 across parts, and the
 * Worker can't afford to hash gigabytes, so the full-file check happens on
 * the home PC: the agent re-reads every original and verifies its hash
 * before marking it saved. Here each part's length is checked exactly.
 */

/**
 * The same parts flow serves two cases: a phone uploading a new large video
 * ("upload", while the photo is pending), and the home PC bringing back an
 * original that is only on its drive ("restore", see restores.ts).
 */
export type PartsTarget = "upload" | "restore";

type OpenUpload = {
  id: string;
  size: number;
  contentType: string;
  multipartId: string | null;
};

async function openUpload(
  db: Db,
  id: string,
  target: PartsTarget,
): Promise<OpenUpload | "done" | null> {
  const photo = await db
    .select({
      id: photos.id,
      size: photos.size,
      status: photos.status,
      originalInCloud: photos.originalInCloud,
      deletedAt: photos.deletedAt,
      contentType: photos.contentType,
      multipartId: photos.multipartId,
    })
    .from(photos)
    .where(eq(photos.id, id))
    .get();
  if (!photo) return null;
  if (target === "upload") return photo.status === "pending" ? photo : "done";
  if (photo.originalInCloud) return "done";
  return photo.status === "on_drive" && photo.deletedAt === null ? photo : null;
}

/** Only rows still in the state the upload started from are updated. */
function stillOpen(id: string, target: PartsTarget) {
  return target === "upload"
    ? and(eq(photos.id, id), eq(photos.status, "pending"))
    : and(
        eq(photos.id, id),
        eq(photos.status, "on_drive"),
        eq(photos.originalInCloud, false),
      );
}

/** Starts (or restarts) a multipart upload for a large file. */
export async function startMultipart(
  db: Db,
  bucket: R2Bucket,
  id: string,
  target: PartsTarget = "upload",
): Promise<MultipartStart | "done" | "not_found" | "not_needed"> {
  const photo = await openUpload(db, id, target);
  if (photo === "done") return "done";
  if (!photo) return "not_found";
  if (!needsParts(photo.size)) return "not_needed";
  if (photo.multipartId) {
    // A fresh start after the page was reloaded; the old parts aren't needed.
    await bucket
      .resumeMultipartUpload(inboxKey(id), photo.multipartId)
      .abort()
      .catch(() => {});
  }
  const upload = await bucket.createMultipartUpload(inboxKey(id), {
    httpMetadata: { contentType: photo.contentType },
  });
  await db
    .update(photos)
    .set({ multipartId: upload.uploadId })
    .where(stillOpen(id, target));
  return { partSize: UPLOAD_PART_BYTES, partCount: partCount(photo.size) };
}

/** Stores part `n`. Its length must match exactly. */
export async function putPart(
  db: Db,
  bucket: R2Bucket,
  id: string,
  n: number,
  body: ReadableStream<Uint8Array>,
  length: number,
  target: PartsTarget = "upload",
): Promise<
  | { etag: string }
  | "done"
  | "not_found"
  | "no_upload"
  | "bad_part"
  | "bad_length"
> {
  const photo = await openUpload(db, id, target);
  if (photo === "done") return "done";
  if (!photo) return "not_found";
  if (!photo.multipartId) return "no_upload";
  const range = partRange(photo.size, n);
  if (!range) return "bad_part";
  if (length !== range.end - range.start) return "bad_length";
  const part = await bucket
    .resumeMultipartUpload(inboxKey(id), photo.multipartId)
    .uploadPart(n, body.pipeThrough(new FixedLengthStream(length)));
  return { etag: part.etag };
}

/** Joins the parts; the original is then in the cloud like any other. */
export async function completeMultipart(
  db: Db,
  bucket: R2Bucket,
  id: string,
  parts: { partNumber: number; etag: string }[],
  target: PartsTarget = "upload",
): Promise<"ok" | "not_found" | "no_upload" | "bad_parts" | "bad_size"> {
  const photo = await openUpload(db, id, target);
  if (photo === "done") return "ok";
  if (!photo) return "not_found";
  if (!photo.multipartId) return "no_upload";
  const expected = partCount(photo.size);
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  if (
    sorted.length !== expected ||
    sorted.some((part, i) => part.partNumber !== i + 1)
  ) {
    return "bad_parts";
  }
  const object = await bucket
    .resumeMultipartUpload(inboxKey(id), photo.multipartId)
    .complete(sorted);
  if (object.size !== photo.size) {
    await bucket.delete(inboxKey(id));
    return "bad_size";
  }
  await db
    .update(photos)
    .set(
      target === "upload"
        ? {
            status: "in_cloud",
            originalInCloud: true,
            uploadedAt: Date.now(),
            multipartId: null,
          }
        : { originalInCloud: true, restoredAt: Date.now(), multipartId: null },
    )
    .where(stillOpen(id, target));
  return "ok";
}
