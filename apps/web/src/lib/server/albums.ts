import { newPhotoId, type Album } from "@memoria/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { isDemo, mineOrSample, notDeletedBy } from "./demo.ts";
import { visible } from "./gallery.ts";
import { albumPhotos, albums, photos } from "./schema.ts";

const sortDate = sql`coalesce(p.taken_at, p.uploaded_at, p.created_at)`;

/**
 * Albums `viewerId` can see, most recently changed first, with photo counts
 * and covers. (In the demo, other visitors' albums are hidden.)
 */
export async function listAlbums(
  db: Db,
  viewerId: string,
  id?: string,
): Promise<Album[]> {
  const where = [
    id ? sql`a.id = ${id}` : undefined,
    mineOrSample(sql`a.created_by`, viewerId),
  ].filter((c) => c !== undefined);
  const shown = and(
    sql`p.deleted_at IS NULL`,
    notDeletedBy(viewerId, sql`p.id`),
  )!;
  const rows = await db.all<{
    id: string;
    name: string;
    created_by: string | null;
    photo_count: number;
    video_count: number;
    cover_photo_id: string | null;
    cover_rotation: number | null;
    updated_at: number;
  }>(sql`
    SELECT x.*, (SELECT rotation FROM photos WHERE id = x.cover_photo_id) AS cover_rotation
    FROM (SELECT a.id, a.name, a.created_by, a.updated_at,
      (SELECT count(*) FROM album_photos ap JOIN photos p ON p.id = ap.photo_id
        WHERE ap.album_id = a.id AND ${shown}) AS photo_count,
      (SELECT count(*) FROM album_photos ap JOIN photos p ON p.id = ap.photo_id
        WHERE ap.album_id = a.id AND p.content_type LIKE 'video/%' AND ${shown}) AS video_count,
      coalesce(
        (SELECT p.id FROM photos p WHERE p.id = a.cover_photo_id AND p.has_thumb = 1 AND ${shown}),
        (SELECT p.id FROM album_photos ap JOIN photos p ON p.id = ap.photo_id
          WHERE ap.album_id = a.id AND p.has_thumb = 1 AND ${shown}
          ORDER BY ${sortDate} DESC, p.id DESC LIMIT 1)
      ) AS cover_photo_id
    FROM albums a
    ${where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``}) x
    ORDER BY x.updated_at DESC
  `);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    photoCount: row.photo_count,
    videoCount: row.video_count,
    coverPhotoId: row.cover_photo_id,
    coverRotation: row.cover_rotation ?? 0,
    updatedAt: row.updated_at,
    // The demo's own: guests can look, but not change them.
    sample: isDemo && row.created_by !== viewerId,
  }));
}

export async function getAlbum(
  db: Db,
  viewerId: string,
  id: string,
): Promise<Album | null> {
  return (await listAlbums(db, viewerId, id))[0] ?? null;
}

/** In the demo, visitors change only the albums they made, not the samples. */
export async function mayChangeAlbum(
  db: Db,
  viewerId: string,
  id: string,
): Promise<boolean> {
  if (!isDemo) return true;
  const album = await db
    .select({ createdBy: albums.createdBy })
    .from(albums)
    .where(eq(albums.id, id))
    .get();
  return album?.createdBy === viewerId;
}

export async function createAlbum(
  db: Db,
  userId: string,
  name: string,
): Promise<Album> {
  const now = Date.now();
  const id = newPhotoId();
  await db
    .insert(albums)
    .values({ id, name, createdBy: userId, createdAt: now, updatedAt: now });
  return {
    id,
    name,
    photoCount: 0,
    videoCount: 0,
    coverPhotoId: null,
    coverRotation: 0,
    updatedAt: now,
    sample: false,
  };
}

export async function updateAlbum(
  db: Db,
  id: string,
  changes: { name?: string; coverPhotoId?: string | null },
): Promise<boolean> {
  if (changes.coverPhotoId) {
    const member = await db
      .select({ id: albumPhotos.photoId })
      .from(albumPhotos)
      .where(
        and(
          eq(albumPhotos.albumId, id),
          eq(albumPhotos.photoId, changes.coverPhotoId),
        ),
      )
      .get();
    if (!member) return false;
  }
  const result = await db
    .update(albums)
    .set({ ...changes, updatedAt: Date.now() })
    .where(eq(albums.id, id));
  return result.meta.changes > 0;
}

/** Deletes the album and its memberships; the photos themselves stay. */
export async function deleteAlbum(db: Db, id: string): Promise<boolean> {
  const result = await db.delete(albums).where(eq(albums.id, id));
  return result.meta.changes > 0;
}

/** Adds or removes photos; returns how many memberships changed. */
export async function changeAlbumPhotos(
  db: Db,
  albumId: string,
  userId: string,
  action: "add" | "remove",
  photoIds: string[],
): Promise<number | null> {
  const album = await db
    .select({ id: albums.id })
    .from(albums)
    .where(eq(albums.id, albumId))
    .get();
  if (!album) return null;
  const ids = [...new Set(photoIds)];
  const now = Date.now();
  let changed = 0;

  // D1 allows at most 100 bound parameters per statement.
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    if (action === "add") {
      const existing = await db
        .select({ id: photos.id })
        .from(photos)
        .where(and(inArray(photos.id, chunk), ...visible(userId)))
        .all();
      if (existing.length === 0) continue;
      const result = await db
        .insert(albumPhotos)
        .values(
          existing.map((p) => ({
            albumId,
            photoId: p.id,
            addedBy: userId,
            addedAt: now,
          })),
        )
        .onConflictDoNothing();
      changed += result.meta.changes;
    } else {
      const result = await db
        .delete(albumPhotos)
        .where(
          and(
            eq(albumPhotos.albumId, albumId),
            inArray(albumPhotos.photoId, chunk),
          ),
        );
      changed += result.meta.changes;
    }
  }
  if (action === "remove") {
    // A removed cover falls back to the newest photo.
    await db.run(sql`
      UPDATE albums SET cover_photo_id = NULL
      WHERE id = ${albumId} AND cover_photo_id IS NOT NULL
        AND cover_photo_id NOT IN (SELECT photo_id FROM album_photos WHERE album_id = ${albumId})
    `);
  }
  await db.update(albums).set({ updatedAt: now }).where(eq(albums.id, albumId));
  return changed;
}
