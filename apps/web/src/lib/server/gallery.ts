import {
  MAX_SLIDES,
  isVideoType,
  type GalleryPage,
  type GalleryPhoto,
  type Slide,
} from "@memoria/shared";
import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { Db } from "./db.ts";
import type { RecentPhoto } from "./batches.ts";
import { albumPhotos, comments, favorites, photos, users } from "./schema.ts";

export const GALLERY_PAGE_SIZE = 120;

/** The gallery's sort key: date taken, else when it was uploaded. */
export const sortDate = sql<number>`coalesce(${photos.takenAt}, ${photos.uploadedAt}, ${photos.createdAt})`;

/** The columns behind a GalleryPhoto, as seen by `userId`. */
const photoColumns = (userId: string) => ({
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
  favorite: sql<number>`exists (SELECT 1 FROM ${favorites} WHERE ${favorites.userId} = ${userId} AND ${favorites.photoId} = ${photos.id})`,
  commentCount: sql<number>`(SELECT count(*) FROM ${comments} WHERE ${comments.photoId} = ${photos.id})`,
  mine: sql<number>`${photos.uploadedBy} = ${userId}`,
  durationMs: photos.durationMs,
  rotation: photos.rotation,
});

interface PhotoRow {
  id: string;
  date: number;
  takenAt: number | null;
  width: number | null;
  height: number | null;
  hasThumb: boolean;
  hasPreview: boolean;
  originalInCloud: boolean;
  status: string;
  contentType: string;
  originalName: string;
  uploadedBy: string | null;
  favorite: number | boolean;
  commentCount: number;
  mine: number | boolean;
  durationMs: number | null;
  rotation: number;
}

function toGalleryPhoto(row: PhotoRow): GalleryPhoto {
  return {
    id: row.id,
    date: row.date,
    dateIsTaken: row.takenAt !== null,
    width: row.width,
    height: row.height,
    hasThumb: row.hasThumb,
    hasPreview: row.hasPreview,
    originalInCloud: row.originalInCloud,
    onDrive: row.status === "on_drive",
    importing: row.status === "importing",
    contentType: row.contentType,
    originalName: row.originalName,
    uploadedBy: row.uploadedBy,
    favorite: Boolean(row.favorite),
    commentCount: row.commentCount,
    mine: Boolean(row.mine),
    durationMs: row.durationMs,
    rotation: row.rotation,
  };
}

/** Cursor = "<sortDate>_<id>" of the last photo on the previous page. */
export function parseCursor(
  cursor: string | null,
): { date: number; id: string } | null {
  const match = cursor?.match(/^(-?\d{1,16})_([a-z2-7]{16})$/);
  return match ? { date: Number(match[1]), id: match[2]! } : null;
}

export interface GalleryFilter {
  /** Only this album's photos. */
  albumId?: string;
  /** Only photos the viewer has hearted. */
  favorites?: boolean;
  /** Only photos this person uploaded (a user id). */
  uploadedBy?: string;
}

/**
 * One page of the library as `userId` sees it, newest first. Unfinished
 * uploads are left out.
 */
/** Finished uploads that aren't in Recently deleted. */
export function visible() {
  return [ne(photos.status, "pending"), isNull(photos.deletedAt)];
}

/** Photos a filter keeps, as `userId` sees the library. */
function filterConditions(
  userId: string,
  { albumId, favorites: onlyFavorites, uploadedBy }: GalleryFilter,
) {
  return [
    ...visible(),
    albumId
      ? sql`${photos.id} IN (SELECT ${albumPhotos.photoId} FROM ${albumPhotos} WHERE ${albumPhotos.albumId} = ${albumId})`
      : undefined,
    onlyFavorites
      ? sql`${photos.id} IN (SELECT ${favorites.photoId} FROM ${favorites} WHERE ${favorites.userId} = ${userId})`
      : undefined,
    uploadedBy ? eq(photos.uploadedBy, uploadedBy) : undefined,
  ];
}

export async function galleryPage(
  db: Db,
  userId: string,
  cursor: string | null,
  {
    limit = GALLERY_PAGE_SIZE,
    ...filter
  }: GalleryFilter & { limit?: number } = {},
): Promise<GalleryPage> {
  const after = parseCursor(cursor);
  const rows = await db
    .select(photoColumns(userId))
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        ...filterConditions(userId, filter),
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
    photos: page.map(toGalleryPhoto),
    nextCursor: rows.length > limit && last ? `${last.date}_${last.id}` : null,
  };
}

/**
 * The page of photos just newer than `cursor` (the newest photo already
 * shown), for scrolling back up after jumping to a year. Newest first, like
 * galleryPage; `nextCursor` is non-null while there are newer photos still.
 */
export async function galleryNewer(
  db: Db,
  userId: string,
  cursor: string,
  {
    limit = GALLERY_PAGE_SIZE,
    ...filter
  }: GalleryFilter & { limit?: number } = {},
): Promise<GalleryPage> {
  const before = parseCursor(cursor);
  if (!before) return { photos: [], nextCursor: null };
  const rows = await db
    .select(photoColumns(userId))
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        ...filterConditions(userId, filter),
        or(
          sql`${sortDate} > ${before.date}`,
          and(
            sql`${sortDate} = ${before.date}`,
            sql`${photos.id} > ${before.id}`,
          ),
        ),
      ),
    )
    .orderBy(sortDate, photos.id)
    .limit(limit + 1)
    .all();
  const page = rows.slice(0, limit).reverse();
  const newest = page[0];
  return {
    photos: page.map(toGalleryPhoto),
    nextCursor:
      rows.length > limit && newest ? `${newest.date}_${newest.id}` : null,
  };
}

/** Years that have photos under a filter, newest first, for the scrubber. */
export async function galleryYears(
  db: Db,
  userId: string,
  filter: GalleryFilter = {},
): Promise<number[]> {
  const year = sql<number>`cast(strftime('%Y', ${sortDate} / 1000, 'unixepoch') as integer)`;
  const rows = await db
    .select({ year })
    .from(photos)
    .where(and(...filterConditions(userId, filter)))
    .groupBy(year)
    .orderBy(desc(year))
    .all();
  return rows.map((row) => row.year);
}

/** Days either side of today that still count as "this week". */
export const ON_THIS_DAY_WINDOW = 3;

/**
 * Photos taken around today's date in earlier years, newest year first.
 * Dates are compared in UTC; with a few days' window either side, the time
 * zone makes no practical difference.
 */
export async function onThisDay(
  db: Db,
  userId: string,
  now: Date = new Date(),
  limit = 24,
): Promise<GalleryPhoto[]> {
  const year = now.getUTCFullYear();
  const dayOfYear = dayOfYearOf(now);
  // Day-of-year distance, wrapping around New Year (Dec 30 is close to Jan 2).
  const takenDay = sql<number>`cast(strftime('%j', ${photos.takenAt} / 1000, 'unixepoch') as integer)`;
  const distance = sql<number>`min(abs(${takenDay} - ${dayOfYear}), 365 - abs(${takenDay} - ${dayOfYear}))`;
  const takenYear = sql<number>`cast(strftime('%Y', ${photos.takenAt} / 1000, 'unixepoch') as integer)`;

  const rows = await db
    .select(photoColumns(userId))
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        ...visible(),
        isNotNull(photos.takenAt),
        eq(photos.hasThumb, true),
        sql`${takenYear} < ${year}`,
        sql`${distance} <= ${ON_THIS_DAY_WINDOW}`,
      ),
    )
    .orderBy(desc(takenYear), photos.takenAt)
    .limit(limit)
    .all();
  return rows.map(toGalleryPhoto);
}

/** 1 for January 1st, in UTC. */
export function dayOfYearOf(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const today = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  return (today - start) / 86_400_000 + 1;
}

/**
 * How many photos (and videos) the library holds, and the year of the oldest:
 * all of it, or what a filter keeps as `userId` sees it.
 */
export async function librarySpan(
  db: Db,
  userId?: string,
  filter: GalleryFilter = {},
): Promise<{ count: number; videos: number; since: number | null }> {
  const row = await db
    .select({
      count: sql<number>`count(*)`,
      videos: sql<number>`count(*) filter (where ${photos.contentType} like 'video/%')`,
      oldest: sql<number | null>`min(${sortDate})`,
    })
    .from(photos)
    .where(and(...(userId ? filterConditions(userId, filter) : visible())))
    .get();
  return {
    count: row?.count ?? 0,
    videos: row?.videos ?? 0,
    since: row?.oldest == null ? null : new Date(row.oldest).getUTCFullYear(),
  };
}

/** How many recent photos Upload looks at to find the latest batches. */
export const RECENT_LOOKBACK = 200;

/**
 * The most recently added photos that have a thumbnail, newest first, for
 * Upload's "Recently added". `complete` says there are no more.
 */
export async function recentlyAdded(
  db: Db,
  limit = RECENT_LOOKBACK,
): Promise<{ photos: RecentPhoto[]; complete: boolean }> {
  const addedAt = sql<number>`coalesce(${photos.uploadedAt}, ${photos.createdAt})`;
  const rows = await db
    .select({
      id: photos.id,
      rotation: photos.rotation,
      contentType: photos.contentType,
      addedAt,
      uploaderId: photos.uploadedBy,
      uploaderName: users.name,
    })
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(and(...visible(), eq(photos.hasThumb, true)))
    .orderBy(desc(addedAt), desc(photos.id))
    .limit(limit + 1)
    .all();
  return {
    photos: rows.slice(0, limit).map((row) => ({
      id: row.id,
      rotation: row.rotation,
      isVideo: row.contentType.startsWith("video/"),
      addedAt: row.addedAt,
      uploaderId: row.uploaderId,
      uploaderName: row.uploaderName,
    })),
    complete: rows.length <= limit,
  };
}

/** People who have uploaded at least one photo, for the "Added by" filter. */
export async function uploaders(
  db: Db,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      sql`exists (SELECT 1 FROM ${photos} WHERE ${photos.uploadedBy} = ${users.id} AND ${photos.status} != 'pending' AND ${photos.deletedAt} IS NULL)`,
    )
    .orderBy(users.name)
    .all();
}

/** Hearts or un-hearts a photo for one person. False if the photo doesn't exist. */
export async function setFavorite(
  db: Db,
  userId: string,
  photoId: string,
  favorite: boolean,
): Promise<boolean> {
  const photo = await db
    .select({ id: photos.id })
    .from(photos)
    .where(and(eq(photos.id, photoId), ...visible()))
    .get();
  if (!photo) return false;
  if (favorite) {
    await db
      .insert(favorites)
      .values({ userId, photoId, createdAt: Date.now() })
      .onConflictDoNothing();
  } else {
    await db
      .delete(favorites)
      .where(and(eq(favorites.userId, userId), eq(favorites.photoId, photoId)));
  }
  return true;
}

/** A user id from a query string (Better Auth ids are short URL-safe strings). */
export function parseUserId(value: string | null): string | null {
  return value && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null;
}

/**
 * A slideshow's photos, oldest first: those with a preview, under a filter,
 * optionally one year, or "On this day" (around today's date in earlier
 * years, oldest year first).
 */
export async function slideshowPhotos(
  db: Db,
  userId: string,
  {
    year,
    onThisDay: aroundToday,
    ...filter
  }: GalleryFilter & { year?: number; onThisDay?: boolean },
  now: Date = new Date(),
): Promise<Slide[]> {
  const sortYear = sql<number>`cast(strftime('%Y', ${sortDate} / 1000, 'unixepoch') as integer)`;
  const takenDay = sql<number>`cast(strftime('%j', ${photos.takenAt} / 1000, 'unixepoch') as integer)`;
  const dayOfYear = dayOfYearOf(now);
  const rows = await db
    .select({
      id: photos.id,
      date: sortDate,
      contentType: photos.contentType,
      inCloud: photos.originalInCloud,
      rotation: photos.rotation,
    })
    .from(photos)
    .where(
      and(
        ...filterConditions(userId, filter),
        eq(photos.hasPreview, true),
        year === undefined ? undefined : sql`${sortYear} = ${year}`,
        aroundToday
          ? and(
              isNotNull(photos.takenAt),
              sql`cast(strftime('%Y', ${photos.takenAt} / 1000, 'unixepoch') as integer) < ${now.getUTCFullYear()}`,
              sql`min(abs(${takenDay} - ${dayOfYear}), 365 - abs(${takenDay} - ${dayOfYear})) <= ${ON_THIS_DAY_WINDOW}`,
            )
          : undefined,
      ),
    )
    .orderBy(asc(sortDate), asc(photos.id))
    .limit(MAX_SLIDES)
    .all();
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    video: isVideoType(row.contentType),
    inCloud: row.inCloud,
    rotation: row.rotation,
  }));
}

/** One photo as `userId` sees it, unless it's deleted or unfinished. */
export async function galleryPhoto(
  db: Db,
  userId: string,
  id: string,
): Promise<GalleryPhoto | null> {
  const row = await db
    .select(photoColumns(userId))
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(and(...visible(), eq(photos.id, id)))
    .get();
  return row ? toGalleryPhoto(row) : null;
}

/** Any one photo with a thumbnail, for "Say cheese". */
export async function randomPhoto(
  db: Db,
): Promise<{ id: string; rotation: number } | null> {
  const row = await db
    .select({ id: photos.id, rotation: photos.rotation })
    .from(photos)
    .where(and(...visible(), eq(photos.hasThumb, true)))
    .orderBy(sql`random()`)
    .limit(1)
    .get();
  return row ?? null;
}
