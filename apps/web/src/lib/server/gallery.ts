import type { GalleryPage } from "@memoria/shared";
import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { albumPhotos, photos, users } from "./schema.ts";

export const GALLERY_PAGE_SIZE = 120;

/** The gallery's sort key: date taken, else when it was uploaded. */
const sortDate = sql<number>`coalesce(${photos.takenAt}, ${photos.uploadedAt}, ${photos.createdAt})`;

/** Cursor = "<sortDate>_<id>" of the last photo on the previous page. */
export function parseCursor(
  cursor: string | null,
): { date: number; id: string } | null {
  const match = cursor?.match(/^(-?\d{1,16})_([a-z2-7]{16})$/);
  return match ? { date: Number(match[1]), id: match[2]! } : null;
}

/** One page of the library, newest first. Unfinished uploads are left out. */
export async function galleryPage(
  db: Db,
  cursor: string | null,
  {
    albumId,
    limit = GALLERY_PAGE_SIZE,
  }: { albumId?: string; limit?: number } = {},
): Promise<GalleryPage> {
  const after = parseCursor(cursor);
  const rows = await db
    .select({
      id: photos.id,
      date: sortDate,
      takenAt: photos.takenAt,
      width: photos.width,
      height: photos.height,
      hasThumb: photos.hasThumb,
      hasPreview: photos.hasPreview,
      originalInCloud: photos.originalInCloud,
      status: photos.status,
      contentType: photos.contentType,
      originalName: photos.originalName,
      uploadedBy: users.name,
    })
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        ne(photos.status, "pending"),
        albumId
          ? sql`${photos.id} IN (SELECT ${albumPhotos.photoId} FROM ${albumPhotos} WHERE ${albumPhotos.albumId} = ${albumId})`
          : undefined,
        after
          ? or(
              sql`${sortDate} < ${after.date}`,
              and(
                sql`${sortDate} = ${after.date}`,
                sql`${photos.id} < ${after.id}`,
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(sortDate), desc(photos.id))
    .limit(limit + 1)
    .all();

  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    photos: page.map((row) => ({
      id: row.id,
      date: row.date,
      dateIsTaken: row.takenAt !== null,
      width: row.width,
      height: row.height,
      hasThumb: row.hasThumb,
      hasPreview: row.hasPreview,
      originalInCloud: row.originalInCloud,
      onDrive: row.status === "on_drive",
      contentType: row.contentType,
      originalName: row.originalName,
      uploadedBy: row.uploadedBy,
    })),
    nextCursor: rows.length > limit && last ? `${last.date}_${last.id}` : null,
  };
}
