import {
  DerivativeKind,
  TRASH_DAYS,
  derivativeKey,
  inboxKey,
  type TrashedPhoto,
} from "@memoria/shared";
import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { isDemo, markForGuest, unmarkForGuest } from "./demo.ts";
import { visible } from "./gallery.ts";
import { guestMarks, photos, removals, users } from "./schema.ts";

const DAY = 24 * 60 * 60 * 1000;
/** D1 allows at most 100 bound parameters per statement. */
const CHUNK = 50;

export interface TrashViewer {
  id: string;
  isAdmin: boolean;
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    out.push(items.slice(i, i + CHUNK));
  }
  return out;
}

/**
 * Moves photos to Recently deleted. People may delete what they uploaded;
 * admins may delete anything. Returns how many moved and how many weren't
 * theirs to delete. A demo guest may delete any sample, for themselves only.
 */
export async function moveToTrash(
  db: Db,
  viewer: TrashViewer,
  photoIds: string[],
  now = Date.now(),
): Promise<{ changed: number; notAllowed: number }> {
  if (isDemo) {
    const changed = await markForGuest(db, viewer.id, "deleted", photoIds);
    return { changed, notAllowed: 0 };
  }
  let changed = 0;
  let notAllowed = 0;
  for (const chunk of chunks([...new Set(photoIds)])) {
    const rows = await db
      .select({ id: photos.id, uploadedBy: photos.uploadedBy })
      .from(photos)
      .where(and(inArray(photos.id, chunk), ...visible(viewer.id)))
      .all();
    const allowed = rows
      .filter((row) => viewer.isAdmin || row.uploadedBy === viewer.id)
      .map((row) => row.id);
    notAllowed += rows.length - allowed.length;
    if (allowed.length === 0) continue;
    const result = await db
      .update(photos)
      .set({ deletedAt: now, deletedBy: viewer.id })
      .where(inArray(photos.id, allowed));
    changed += result.meta.changes;
  }
  return { changed, notAllowed };
}

/** Puts photos back from Recently deleted. Anyone may restore. */
export async function restoreFromTrash(
  db: Db,
  viewerId: string,
  photoIds: string[],
): Promise<number> {
  if (isDemo) return unmarkForGuest(db, viewerId, "deleted", photoIds);
  let changed = 0;
  for (const chunk of chunks([...new Set(photoIds)])) {
    const result = await db
      .update(photos)
      .set({ deletedAt: null, deletedBy: null })
      .where(and(inArray(photos.id, chunk), isNotNull(photos.deletedAt)));
    changed += result.meta.changes;
  }
  return changed;
}

/** In the demo, what this guest deleted. */
const deletedByGuest = (guestId: string) =>
  and(eq(guestMarks.userId, guestId), eq(guestMarks.kind, "deleted"));

/** Recently deleted as `viewerId` sees it, most recently deleted first. */
export async function listTrash(
  db: Db,
  viewerId: string,
  limit = 500,
): Promise<TrashedPhoto[]> {
  if (isDemo) {
    const rows = await db
      .select({
        id: photos.id,
        originalName: photos.originalName,
        contentType: photos.contentType,
        hasThumb: photos.hasThumb,
        rotation: photos.rotation,
        deletedAt: guestMarks.createdAt,
      })
      .from(guestMarks)
      .innerJoin(photos, eq(photos.id, guestMarks.photoId))
      .where(deletedByGuest(viewerId))
      .orderBy(desc(guestMarks.createdAt), desc(photos.id))
      .limit(limit)
      .all();
    return rows.map((row) => ({
      ...row,
      deletedBy: null,
      purgeAt: purgeTime(row.deletedAt),
    }));
  }
  const rows = await db
    .select({
      id: photos.id,
      originalName: photos.originalName,
      contentType: photos.contentType,
      hasThumb: photos.hasThumb,
      rotation: photos.rotation,
      deletedAt: photos.deletedAt,
      deletedBy: users.name,
    })
    .from(photos)
    .leftJoin(users, eq(users.id, photos.deletedBy))
    .where(isNotNull(photos.deletedAt))
    .orderBy(desc(photos.deletedAt), desc(photos.id))
    .limit(limit)
    .all();
  return rows.map((row) => ({
    id: row.id,
    originalName: row.originalName,
    contentType: row.contentType,
    hasThumb: row.hasThumb,
    rotation: row.rotation,
    deletedAt: row.deletedAt!,
    deletedBy: row.deletedBy,
    purgeAt: purgeTime(row.deletedAt!),
  }));
}

/** How many things are in Recently deleted, and how many of them are videos. */
export async function trashCount(
  db: Db,
  viewerId: string,
): Promise<{ count: number; videos: number }> {
  const counts = {
    count: sql<number>`count(*)`,
    videos: sql<number>`count(*) filter (where ${photos.contentType} like 'video/%')`,
  };
  const row = isDemo
    ? await db
        .select(counts)
        .from(guestMarks)
        .innerJoin(photos, eq(photos.id, guestMarks.photoId))
        .where(deletedByGuest(viewerId))
        .get()
    : await db
        .select(counts)
        .from(photos)
        .where(isNotNull(photos.deletedAt))
        .get();
  return row ?? { count: 0, videos: 0 };
}

/** When a photo deleted at `deletedAt` is removed for good. */
export function purgeTime(deletedAt: number): number {
  return deletedAt + TRASH_DAYS * DAY;
}

/** The R2 objects a photo may have. */
export function objectKeys(id: string): string[] {
  return [
    inboxKey(id),
    ...DerivativeKind.options.map((kind) => derivativeKey(kind, id)),
  ];
}

/**
 * Removes photos for good: their cloud files and rows (albums, favorites and
 * comments go with them). Originals already on the home drive are queued in
 * `removals` for the agent to move aside; it never deletes them. Only photos
 * already in Recently deleted are touched.
 */
async function purge(
  db: Db,
  bucket: R2Bucket,
  photoIds: string[],
  now: number,
): Promise<number> {
  let purged = 0;
  for (const chunk of chunks(photoIds)) {
    const rows = await db
      .select({ id: photos.id, drivePath: photos.drivePath })
      .from(photos)
      .where(and(inArray(photos.id, chunk), isNotNull(photos.deletedAt)))
      .all();
    if (rows.length === 0) continue;
    await bucket.delete(rows.flatMap((row) => objectKeys(row.id)));
    const onDrive = rows.filter((row) => row.drivePath !== null);
    if (onDrive.length > 0) {
      await db
        .insert(removals)
        .values(
          onDrive.map((row) => ({
            photoId: row.id,
            drivePath: row.drivePath!,
            removedAt: now,
          })),
        )
        .onConflictDoNothing();
    }
    const result = await db.delete(photos).where(
      inArray(
        photos.id,
        rows.map((row) => row.id),
      ),
    );
    purged += result.meta.changes;
  }
  return purged;
}

/** Removes for good everything deleted more than TRASH_DAYS ago (the cron). */
export async function purgeExpired(
  db: Db,
  bucket: R2Bucket,
  now = Date.now(),
): Promise<number> {
  const rows = await db
    .select({ id: photos.id })
    .from(photos)
    .where(lt(photos.deletedAt, now - TRASH_DAYS * DAY))
    .limit(1000)
    .all();
  return purge(
    db,
    bucket,
    rows.map((row) => row.id),
    now,
  );
}

/** An admin removes photos from Recently deleted for good, now. */
export async function purgeNow(
  db: Db,
  bucket: R2Bucket,
  photoIds: string[],
  now = Date.now(),
): Promise<number> {
  return purge(db, bucket, [...new Set(photoIds)], now);
}

/** Originals for the agent to move aside, oldest first. */
export async function pendingRemovals(
  db: Db,
  limit = 200,
): Promise<{ photoId: string; drivePath: string }[]> {
  return db
    .select({ photoId: removals.photoId, drivePath: removals.drivePath })
    .from(removals)
    .orderBy(removals.removedAt)
    .limit(limit)
    .all();
}

/** The agent moved these aside (or found them already gone). */
export async function confirmRemovals(
  db: Db,
  photoIds: string[],
): Promise<number> {
  let changed = 0;
  for (const chunk of chunks([...new Set(photoIds)])) {
    const result = await db
      .delete(removals)
      .where(inArray(removals.photoId, chunk));
    changed += result.meta.changes;
  }
  return changed;
}
