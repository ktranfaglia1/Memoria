import { env } from "cloudflare:workers";
import { derivativeKey, inboxKey, newPhotoId } from "@memoria/shared";
import { count, desc, eq, inArray, notLike, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { BATCH_GAP_MS } from "./batches.ts";
import { sampleActivity } from "./demo-activity.ts";
import { DEMO_FAMILY, demoFamilyEmail } from "./demo-family.ts";
import { readJpeg } from "./jpeg.ts";
import * as schema from "./schema.ts";
import {
  albumPhotos,
  albums,
  comments,
  favorites,
  photos,
  users,
} from "./schema.ts";

/**
 * The public demo's library, as the family site's admin page sees it: admins
 * add sample photos to it from their phone. Access is one-way: the family
 * Worker can reach the demo's database and bucket, never the reverse. This is
 * the only module that touches DEMO_DB or DEMO_BUCKET, only admin-only pages
 * and routes call it (each checks roleOf), and it never reads the family
 * library, so
 * nothing of the family's can end up in the demo by mistake. Everything it
 * stores has been re-encoded in the browser and is checked here to carry no
 * EXIF, XMP or IPTC (so no location).
 *
 * Null when the bindings aren't there (in the demo itself).
 */
export function demoLibrary() {
  if (!env.DEMO_DB || !env.DEMO_BUCKET) return null;
  return {
    db: drizzle(env.DEMO_DB, { schema }),
    bucket: env.DEMO_BUCKET,
  };
}
export type DemoLibrary = NonNullable<ReturnType<typeof demoLibrary>>;

/** Largest file each upload part may be. */
export const DEMO_LIMITS = {
  original: 12 * 1024 ** 2,
  preview: 4 * 1024 ** 2,
  thumb: 512 * 1024,
} as const;
/** The original's long edge, as the seed script makes it. */
export const DEMO_ORIGINAL_EDGE = 3072;

/** How many photos the demo has, counting any a guest deleted. */
export async function demoPhotoCount({ db }: DemoLibrary): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(photos)
    .where(notLike(photos.contentType, "video/%"))
    .get();
  return row?.n ?? 0;
}

/** The demo's photos, newest first, for the admin page's grid. */
export function listDemoPhotos({ db }: DemoLibrary) {
  return db
    .select({
      id: photos.id,
      takenAt: photos.takenAt,
      uploadedAt: photos.uploadedAt,
      contentType: photos.contentType,
    })
    .from(photos)
    .orderBy(desc(photos.uploadedAt))
    .all();
}

export interface DemoUpload {
  original: Uint8Array<ArrayBuffer>;
  preview: Uint8Array<ArrayBuffer>;
  thumb: Uint8Array<ArrayBuffer>;
  takenAt: number | null;
}

/**
 * Adds one photo to the demo, credited to someone of the made-up family.
 * Returns an error message for anything it refuses.
 */
export async function addDemoPhoto(
  { db, bucket }: DemoLibrary,
  upload: DemoUpload,
  now = Date.now(),
): Promise<{ id: string } | { error: string }> {
  const parts = {
    original: readJpeg(upload.original),
    preview: readJpeg(upload.preview),
    thumb: readJpeg(upload.thumb),
  };
  for (const [kind, info] of Object.entries(parts)) {
    if (!info) return { error: `The ${kind} isn't a JPEG.` };
    if (info.hasMetadata)
      return { error: `The ${kind} still has EXIF or other metadata.` };
    const bytes = upload[kind as keyof typeof parts].length;
    if (bytes > DEMO_LIMITS[kind as keyof typeof DEMO_LIMITS])
      return { error: `The ${kind} is too large.` };
  }
  if (
    Math.max(parts.original!.width, parts.original!.height) > DEMO_ORIGINAL_EDGE
  ) {
    return { error: "The original is larger than the demo keeps." };
  }

  const sha256 = [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", upload.original)),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const existing = await db
    .select({ id: photos.id })
    .from(photos)
    .where(eq(photos.sha256, sha256))
    .get();
  if (existing) return { error: "That photo is already in the demo." };

  const family = await demoFamily(db, now);
  const n = await db.$count(photos);
  // Photos added in one sitting are one person's; the next is someone else's.
  const last = await db
    .select({ by: photos.uploadedBy, at: photos.uploadedAt })
    .from(photos)
    .orderBy(desc(photos.uploadedAt))
    .limit(1)
    .get();
  const turn = family.indexOf(last?.by ?? "");
  const sameSitting = turn >= 0 && now - (last?.at ?? 0) <= BATCH_GAP_MS;
  const uploadedBy = family[(sameSitting ? turn : turn + 1) % family.length]!;
  const id = newPhotoId();
  const jpeg = { httpMetadata: { contentType: "image/jpeg" } };
  // The files first: a row never points at a missing file.
  await Promise.all([
    bucket.put(inboxKey(id), upload.original, jpeg),
    bucket.put(derivativeKey("preview", id), upload.preview, jpeg),
    bucket.put(derivativeKey("thumb", id), upload.thumb, jpeg),
  ]);
  // Taken in the future (a wrong camera clock) would sort above everything.
  const takenAt =
    upload.takenAt !== null && upload.takenAt > 0 && upload.takenAt <= now
      ? Math.round(upload.takenAt)
      : now;
  await db.insert(photos).values({
    id,
    sha256,
    size: upload.original.length,
    contentType: "image/jpeg",
    originalName: `photo-${String(n + 1).padStart(3, "0")}.jpg`,
    uploadedBy,
    // As the seed script stores them: backed up, original in the bucket.
    status: "on_drive",
    originalInCloud: true,
    takenAt,
    createdAt: now,
    uploadedAt: now,
    hasThumb: true,
    hasPreview: true,
    width: parts.preview!.width,
    height: parts.preview!.height,
    backedUpAt: now,
  });
  return { id };
}

/** The made-up family's user ids, adding them if the demo has none yet. */
async function demoFamily(db: DemoLibrary["db"], now: number) {
  const emails = DEMO_FAMILY.map(demoFamilyEmail);
  const found = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(inArray(users.email, emails))
    .all();
  if (found.length > 0) {
    return found
      .sort((a, b) => emails.indexOf(a.email) - emails.indexOf(b.email))
      .map((u) => u.id);
  }
  const added = DEMO_FAMILY.map((name) => ({
    id: newPhotoId(),
    name,
    email: demoFamilyEmail(name),
    emailVerified: true,
    createdAt: new Date(now),
    updatedAt: new Date(now),
  }));
  await db.insert(users).values(added);
  return added.map((u) => u.id);
}

/** D1 takes at most 100 bound values in a statement. */
const inFifties = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) =>
    ids.slice(i * 50, (i + 1) * 50),
  );

/**
 * Gives the demo its made-up family's albums, hearts and comments, from the
 * photos it has now, in place of any they had, and shares out who added which
 * photos. What guests made stays.
 */
export async function fillDemo(
  { db }: DemoLibrary,
  now = Date.now(),
): Promise<{ albums: number; hearts: number; comments: number }> {
  const family = await demoFamily(db, now);
  const list = await db
    .select({
      id: photos.id,
      date: sql<number>`coalesce(${photos.takenAt}, ${photos.createdAt})`,
    })
    .from(photos)
    .all();
  const made = sampleActivity(list, family, now);
  await db.batch([
    db.delete(albums).where(inArray(albums.createdBy, family)),
    db.delete(favorites).where(inArray(favorites.userId, family)),
    db.delete(comments).where(inArray(comments.userId, family)),
    ...made.uploads.flatMap(({ by, at, ids }) =>
      inFifties(ids).map((some) =>
        db
          .update(photos)
          .set({ uploadedBy: by, uploadedAt: at })
          .where(inArray(photos.id, some)),
      ),
    ),
    // A statement each: D1 takes at most 100 bound values in one.
    ...made.albums.flatMap((album) => [
      db.insert(albums).values({
        id: album.id,
        name: album.name,
        createdBy: album.by,
        createdAt: album.at,
        updatedAt: album.at,
      }),
      ...album.ids.map((photoId) =>
        db.insert(albumPhotos).values({
          albumId: album.id,
          photoId,
          addedBy: album.by,
          addedAt: album.at,
        }),
      ),
    ]),
    ...made.hearts.map((heart) =>
      db.insert(favorites).values({
        userId: heart.by,
        photoId: heart.photoId,
        createdAt: heart.at,
      }),
    ),
    ...made.comments.map((comment) =>
      db.insert(comments).values({
        id: comment.id,
        photoId: comment.photoId,
        userId: comment.by,
        body: comment.body,
        createdAt: comment.at,
      }),
    ),
  ]);
  return {
    albums: made.albums.length,
    hearts: made.hearts.length,
    comments: made.comments.length,
  };
}

/**
 * Removes a photo from the demo for good: its row (comments, favorites and
 * album places go with it) and its files.
 */
export async function removeDemoPhoto(
  { db, bucket }: DemoLibrary,
  id: string,
): Promise<boolean> {
  const row = await db
    .select({ id: photos.id })
    .from(photos)
    .where(eq(photos.id, id))
    .get();
  if (!row) return false;
  await db.run(sql`DELETE FROM photos WHERE id = ${id}`);
  await bucket.delete([
    inboxKey(id),
    derivativeKey("preview", id),
    derivativeKey("thumb", id),
  ]);
  return true;
}
