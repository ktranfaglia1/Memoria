import {
  MAX_SLIDES,
  isVideoType,
  type GalleryPage,
  type GalleryPhoto,
  type Selectable,
  type Slide,
} from "@memoria/shared";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Db } from "./db.ts";
import type { RecentPhoto } from "./batches.ts";
import {
  heartsFor,
  isDemo,
  markForGuest,
  mineOrSample,
  notDeletedBy,
  unmarkForGuest,
} from "./demo.ts";
import { searchTerms, type SearchTerm } from "./search.ts";
import { albumPhotos, comments, favorites, photos, users } from "./schema.ts";

export const GALLERY_PAGE_SIZE = 120;

/** The gallery's sort key: date taken, else when it was uploaded. */
export const sortDate = sql<number>`coalesce(${photos.takenAt}, ${photos.uploadedAt}, ${photos.createdAt})`;

/**
 * 1 if the photo is a favorite, as `userId` sees the library. Favorites are
 * the whole family's: a photo is one if anybody hearted it, and un-hearting
 * it takes it out for everybody. (The demo differs: see heartsFor.)
 */
export const isFavorite = (userId: string) =>
  sql<number>`exists (SELECT 1 FROM ${favorites} WHERE ${favorites.photoId} = ${photos.id} AND ${heartsFor(userId)})`;

/** Only favorites, starting from the favorites' own rows. */
const amongFavorites = (userId: string) =>
  sql`${photos.id} IN (SELECT ${favorites.photoId} FROM ${favorites} WHERE ${heartsFor(userId)})`;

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
  favorite: isFavorite(userId),
  commentCount: sql<number>`(SELECT count(*) FROM ${comments} WHERE ${and(sql`${comments.photoId} = ${photos.id}`, mineOrSample(comments.userId, userId))})`,
  mine: sql<number>`${photos.uploadedBy} = ${userId}`,
  durationMs: photos.durationMs,
  rotation: photos.rotation,
  dateFixed: photos.dateFixed,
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
  dateFixed: boolean;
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
    dateFixed: row.dateFixed,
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
  /** Only favorites (see heartsFor). */
  favorites?: boolean;
  /** Only photos this person uploaded (a user id). */
  uploadedBy?: string;
  /** Only videos. */
  videos?: boolean;
  /** Only what this search finds (see search.ts). */
  search?: string;
}

/**
 * One page of the library as `userId` sees it, newest first. Unfinished
 * uploads are left out.
 */
/** Finished uploads that aren't in Recently deleted, as `viewerId` sees it. */
export function visible(viewerId: string) {
  return [
    ne(photos.status, "pending"),
    isNull(photos.deletedAt),
    notDeletedBy(viewerId, photos.id),
  ];
}

/**
 * visible(), with a unary + on deleted_at so SQLite doesn't pick
 * photos_sort_idx (which starts with it): for queries that find their few
 * photos another way (by date taken, or from an album or favorites).
 */
function visibleByDateTaken(viewerId: string) {
  return [
    ne(photos.status, "pending"),
    sql`+${photos.deletedAt} IS NULL`,
    notDeletedBy(viewerId, photos.id),
  ];
}

/**
 * Photos a filter keeps, as `userId` sees the library. An album or
 * the favorites are usually a small part of it: there, `+deleted_at`
 * keeps SQLite from reading every photo in photos_sort_idx, so it starts from
 * the album's or the favorites' own rows instead.
 */
function filterConditions(
  userId: string,
  {
    albumId,
    favorites: onlyFavorites,
    uploadedBy,
    videos,
    search,
  }: GalleryFilter,
  shown = albumId || onlyFavorites
    ? visibleByDateTaken(userId)
    : visible(userId),
) {
  return [
    ...shown,
    albumId
      ? sql`${photos.id} IN (SELECT ${albumPhotos.photoId} FROM ${albumPhotos} WHERE ${albumPhotos.albumId} = ${albumId})`
      : undefined,
    onlyFavorites ? amongFavorites(userId) : undefined,
    uploadedBy ? eq(photos.uploadedBy, uploadedBy) : undefined,
    videos ? isVideo : undefined,
    ...(search ? searchTerms(search).map((t) => matching(userId, t)) : []),
  ];
}

const isVideo = sql`${photos.contentType} LIKE 'video/%'`;

/**
 * Photos one word of a search finds. (instr, not LIKE: D1 refuses long LIKE
 * patterns, and nothing typed needs escaping.)
 */
function matching(userId: string, term: SearchTerm): SQL {
  const has = (column: string) =>
    sql`instr(lower(${sql.raw(column)}), ${term.text}) > 0`;
  const among = (condition: SQL, owner: string) =>
    and(condition, mineOrSample(sql.raw(owner), userId));
  return or(
    sql`instr(lower(${photos.originalName}), ${term.text}) > 0`,
    sql`${photos.uploadedBy} IN (SELECT id FROM users WHERE ${has("name")})`,
    sql`${photos.id} IN (SELECT photo_id FROM album_photos WHERE album_id IN (SELECT id FROM albums WHERE ${among(has("name"), "created_by")}))`,
    sql`${photos.id} IN (SELECT photo_id FROM comments WHERE ${among(has("body"), "user_id")})`,
    term.month
      ? sql`cast(strftime('%m', ${sortDate} / 1000, 'unixepoch') as integer) = ${term.month}`
      : undefined,
    term.year ? inYear(term.year) : undefined,
    term.kind === "video" ? isVideo : undefined,
    term.kind === "photo" ? sql`NOT ${isVideo}` : undefined,
    term.favorite ? amongFavorites(userId) : undefined,
  )!;
}

/** Whether there's any video, for offering the Videos filter. */
export async function hasVideos(db: Db, viewerId: string): Promise<boolean> {
  const row = await db
    .select({ id: photos.id })
    .from(photos)
    .where(and(...visible(viewerId), isVideo))
    .limit(1)
    .get();
  return Boolean(row);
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

/** The year (UTC) a photo sorts under. */
const sortYear = sql<number>`cast(strftime('%Y', ${sortDate} / 1000, 'unixepoch') as integer)`;

/**
 * Photos that sort under `year` (UTC). Written as a range of sortDate, not
 * as the year of each photo, so SQLite reads only that year's photos from
 * photos_sort_idx instead of working out the year of every one.
 */
export function inYear(year: number): SQL {
  return sql`(${sortDate} >= ${Date.UTC(year, 0, 1)} AND ${sortDate} < ${Date.UTC(year + 1, 0, 1)})`;
}

/** Years that have photos under a filter, newest first, for the scrubber. */
export async function galleryYears(
  db: Db,
  userId: string,
  filter: GalleryFilter = {},
): Promise<number[]> {
  const rows = await db
    .select({ year: sortYear })
    .from(photos)
    .where(and(...filterConditions(userId, filter)))
    .groupBy(sortYear)
    .orderBy(desc(sortYear))
    .all();
  return rows.map((row) => row.year);
}

/** What the Photos page needs to know about the whole of what it shows. */
export interface LibraryOverview {
  /** How many photos (and videos), and the year of the oldest. */
  span: { count: number; videos: number; since: number | null };
  /** Years that have photos, newest first, for the scrubber. */
  years: number[];
  /**
   * How many of them arrived before `arrivedBefore` (for the milestone
   * celebration, which counts the whole library).
   */
  before: number;
}

/**
 * The Photos page's counts and years in one pass over the library (or what a
 * filter keeps, as `userId` sees it). It reads every photo shown, so it runs
 * once per page load, not once per number.
 */
export async function libraryOverview(
  db: Db,
  userId: string,
  filter: GalleryFilter = {},
  arrivedBefore = 0,
): Promise<LibraryOverview> {
  const arrived = sql`coalesce(${photos.uploadedAt}, ${photos.createdAt})`;
  const rows = await db
    .select({
      year: sortYear,
      count: sql<number>`count(*)`,
      videos: sql<number>`count(*) filter (where ${photos.contentType} like 'video/%')`,
      before: sql<number>`coalesce(sum(${arrived} < ${arrivedBefore}), 0)`,
    })
    .from(photos)
    .where(and(...filterConditions(userId, filter)))
    .groupBy(sortYear)
    .orderBy(desc(sortYear))
    .all();
  const sum = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    span: {
      count: sum((row) => row.count),
      videos: sum((row) => row.videos),
      since: rows.at(-1)?.year ?? null,
    },
    years: rows.map((row) => row.year),
    before: sum((row) => row.before),
  };
}

/** Days either side of today that still count as "this week". */
export const ON_THIS_DAY_WINDOW = 3;

/** How many earlier years "On this day" looks back through. */
const ON_THIS_DAY_YEARS = 100;

/**
 * For "On this day": the stretch of `ON_THIS_DAY_WINDOW` days either side of
 * today's date (UTC) in each earlier year, newest first, as [start, end)
 * times. A window near New Year reaches into the year next to it.
 */
export function onThisDayRanges(
  now: Date,
  years = ON_THIS_DAY_YEARS,
): [number, number][] {
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const ranges: [number, number][] = [];
  for (let back = 1; back <= years; back++) {
    const year = now.getUTCFullYear() - back;
    ranges.push([
      Date.UTC(year, month, day - ON_THIS_DAY_WINDOW),
      Date.UTC(year, month, day + ON_THIS_DAY_WINDOW + 1),
    ]);
  }
  return ranges;
}

/**
 * Taken within the "On this day" window in an earlier year. The times are
 * whole numbers made here, not input, so they are written into the SQL as
 * they are: a hundred ranges would pass D1's limit of 100 bound values. The
 * ORs are nested in halves, as D1 also refuses an expression more than 100
 * deep (which a plain chain of them would be). SQLite looks each range up
 * in photos_taken_idx.
 */
function aroundToday(now: Date): SQL {
  const ranges = onThisDayRanges(now).map(
    ([start, end]) =>
      sql`(${photos.takenAt} >= ${sql.raw(String(start))} AND ${photos.takenAt} < ${sql.raw(String(end))})`,
  );
  const either = (terms: SQL[]): SQL => {
    if (terms.length === 1) return terms[0]!;
    const half = Math.ceil(terms.length / 2);
    return sql`(${either(terms.slice(0, half))} OR ${either(terms.slice(half))})`;
  };
  // In a subquery of its own: in a fuller query (joins, subqueries in the
  // columns, an ORDER BY) SQLite otherwise read every photo instead.
  return sql`${photos.id} IN (SELECT ${photos.id} FROM ${photos} WHERE ${either(ranges)})`;
}

/**
 * Photos taken around today's date in earlier years, newest year first.
 * Dates are compared in UTC; with a few days' window either side, the time
 * zone makes no practical difference. Each year's few days are looked up in
 * photos_taken_idx, rather than reading the whole library.
 */
export async function onThisDay(
  db: Db,
  userId: string,
  now: Date = new Date(),
  limit = 24,
): Promise<GalleryPhoto[]> {
  const takenYear = sql<number>`cast(strftime('%Y', ${photos.takenAt} / 1000, 'unixepoch') as integer)`;

  const rows = await db
    .select(photoColumns(userId))
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        ...visibleByDateTaken(userId),
        eq(photos.hasThumb, true),
        aroundToday(now),
      ),
    )
    .orderBy(desc(takenYear), photos.takenAt)
    .limit(limit)
    .all();
  return rows.map(toGalleryPhoto);
}

/** How many recent photos Upload looks at to find the latest batches. */
export const RECENT_LOOKBACK = 200;

/**
 * The most recently added photos that have a thumbnail, newest first, for
 * Upload's "Recently added". `complete` says there are no more.
 */
export async function recentlyAdded(
  db: Db,
  viewerId: string,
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
    .where(and(...visible(viewerId), eq(photos.hasThumb, true)))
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
  viewerId: string,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      sql`exists (SELECT 1 FROM ${photos} WHERE ${and(sql`${photos.uploadedBy} = ${users.id}`, ...visible(viewerId))})`,
    )
    .orderBy(users.name)
    .all();
}

/** Makes a photo a favorite, or not one. False if the photo doesn't exist. */
export async function setFavorite(
  db: Db,
  userId: string,
  photoId: string,
  favorite: boolean,
): Promise<boolean> {
  const photo = await db
    .select({ id: photos.id })
    .from(photos)
    .where(and(eq(photos.id, photoId), ...visible(userId)))
    .get();
  if (!photo) return false;
  if (isDemo) {
    await setGuestHearts(db, userId, [photoId], favorite);
  } else if (favorite) {
    await db
      .insert(favorites)
      .values({ userId, photoId, createdAt: Date.now() })
      .onConflictDoNothing();
  } else {
    await db.delete(favorites).where(eq(favorites.photoId, photoId));
  }
  return true;
}

/**
 * A demo guest's hearts: their own row, and a mark instead of touching the
 * sample family's, which other guests still see.
 */
async function setGuestHearts(
  db: Db,
  guestId: string,
  photoIds: string[],
  favorite: boolean,
): Promise<void> {
  if (favorite) {
    await unmarkForGuest(db, guestId, "unhearted", photoIds);
    await heart(db, guestId, photoIds);
    return;
  }
  for (let i = 0; i < photoIds.length; i += IDS_AT_ONCE) {
    const some = photoIds.slice(i, i + IDS_AT_ONCE);
    await db
      .delete(favorites)
      .where(
        and(eq(favorites.userId, guestId), inArray(favorites.photoId, some)),
      );
  }
  await markForGuest(db, guestId, "unhearted", photoIds);
}

/** D1 allows at most 100 bound values in a statement. */
const IDS_AT_ONCE = 50;

/** Adds `userId`'s heart to photos that are in the library. */
async function heart(db: Db, userId: string, photoIds: string[]) {
  for (let i = 0; i < photoIds.length; i += IDS_AT_ONCE) {
    await db.run(sql`
      INSERT OR IGNORE INTO favorites (user_id, photo_id, created_at)
      SELECT ${userId}, id, ${Date.now()} FROM photos
      WHERE id IN ${photoIds.slice(i, i + IDS_AT_ONCE)} AND status != 'pending' AND deleted_at IS NULL`);
  }
}

/** The same for many photos at once. */
export async function setFavorites(
  db: Db,
  userId: string,
  photoIds: string[],
  favorite: boolean,
): Promise<void> {
  const ids = [...new Set(photoIds)];
  if (isDemo) return setGuestHearts(db, userId, ids, favorite);
  if (favorite) return heart(db, userId, ids);
  for (let i = 0; i < ids.length; i += IDS_AT_ONCE) {
    await db
      .delete(favorites)
      .where(inArray(favorites.photoId, ids.slice(i, i + IDS_AT_ONCE)));
  }
}

/** The favorites in short, for their tile on the Albums page. */
export async function favoritesTile(
  db: Db,
  userId: string,
): Promise<{
  count: number;
  videos: number;
  cover: { id: string; rotation: number } | null;
}> {
  const mine = and(...visibleByDateTaken(userId), amongFavorites(userId));
  const [total, cover] = await Promise.all([
    db
      .select({
        n: sql<number>`count(*)`,
        videos: sql<number>`count(*) filter (where ${photos.contentType} like 'video/%')`,
      })
      .from(photos)
      .where(mine)
      .get(),
    db
      .select({ id: photos.id, rotation: photos.rotation })
      .from(photos)
      .where(and(mine, eq(photos.hasThumb, true)))
      .orderBy(desc(sortDate), desc(photos.id))
      .limit(1)
      .get(),
  ]);
  return {
    count: total?.n ?? 0,
    videos: total?.videos ?? 0,
    cover: cover ?? null,
  };
}

/**
 * Every photo under a filter, for Select all (the page itself only has the
 * ones scrolled to so far); `from` and `to` (ms) keep one month.
 */
export async function selectable(
  db: Db,
  userId: string,
  { from, to, ...filter }: GalleryFilter & { from?: number; to?: number } = {},
): Promise<Selectable[]> {
  const rows = await db
    .select({
      id: photos.id,
      mine: sql<number>`${photos.uploadedBy} = ${userId}`,
      favorite: isFavorite(userId),
      date: sortDate,
      contentType: photos.contentType,
    })
    .from(photos)
    .where(
      and(
        ...filterConditions(userId, filter),
        from === undefined ? undefined : sql`${sortDate} >= ${from}`,
        to === undefined ? undefined : sql`${sortDate} < ${to}`,
      ),
    )
    .all();
  return rows.map((row) => ({
    id: row.id,
    mine: Boolean(row.mine),
    favorite: Boolean(row.favorite),
    date: row.date,
    contentType: row.contentType,
  }));
}

/** Some photos as they are now; ones since deleted are left out. */
export async function photosById(
  db: Db,
  userId: string,
  ids: string[],
): Promise<GalleryPhoto[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select(photoColumns(userId))
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        inArray(photos.id, ids.slice(0, IDS_AT_ONCE)),
        ...visibleByDateTaken(userId),
      ),
    )
    .all();
  return rows.map(toGalleryPhoto);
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
    onThisDay: onlyAroundToday,
    ...filter
  }: GalleryFilter & { year?: number; onThisDay?: boolean },
  now: Date = new Date(),
): Promise<Slide[]> {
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
        ...filterConditions(
          userId,
          filter,
          onlyAroundToday ? visibleByDateTaken(userId) : undefined,
        ),
        eq(photos.hasPreview, true),
        year === undefined ? undefined : inYear(year),
        onlyAroundToday ? aroundToday(now) : undefined,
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
    .where(and(...visible(userId), eq(photos.id, id)))
    .get();
  return row ? toGalleryPhoto(row) : null;
}

/** Any one photo with a thumbnail, for "Say cheese". */
export async function randomPhoto(
  db: Db,
  viewerId: string,
): Promise<{ id: string; rotation: number } | null> {
  const row = await db
    .select({ id: photos.id, rotation: photos.rotation })
    .from(photos)
    .where(and(...visible(viewerId), eq(photos.hasThumb, true)))
    .orderBy(sql`random()`)
    .limit(1)
    .get();
  return row ?? null;
}
