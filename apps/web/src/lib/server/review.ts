import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { mineOrSample } from "./demo.ts";
import { inYear as dated, isFavorite, sortDate, visible } from "./gallery.ts";
import { comments, favorites, photos, users } from "./schema.ts";

/** The first two weeks of January look back on the year just ended. */
export const REVIEW_DAYS = 14;

/**
 * The demo shows a year in review all year round: the latest year before
 * `year` with photos, or `year` itself if there are none before it.
 */
export async function latestReviewYear(db: Db, year: number): Promise<number> {
  // The newest photo dated before `year`, found in photos_sort_idx.
  const row = await db
    .select({ date: sortDate })
    .from(photos)
    .where(and(...visible(), sql`${sortDate} < ${Date.UTC(year, 0, 1)}`))
    .orderBy(desc(sortDate))
    .limit(1)
    .get();
  return row ? new Date(row.date).getUTCFullYear() : year;
}

/** The year to look back on, on this (New York) date: last year, Jan 1–14. */
export function reviewYearFor(day: {
  year: number;
  month: number;
  day: number;
}): number | null {
  return day.month === 1 && day.day <= REVIEW_DAYS ? day.year - 1 : null;
}

export interface ReviewPhoto {
  id: string;
  rotation: number;
}

export interface YearReview {
  year: number;
  photos: number;
  videos: number;
  /** The year before's total, to compare. */
  lastYear: number;
  /** Photos and videos in each month, January first. */
  months: number[];
  /** Who added them, most first. */
  people: { name: string; count: number }[];
  /** For the slideshow: favorites first, then at random. */
  picks: ReviewPhoto[];
  /** The favorite with the most comments, if any has one. */
  mostLoved: (ReviewPhoto & { comments: number }) | null;
}

/** A look back at everything in the library dated `year`, as `userId` sees it. */
export async function yearReview(
  db: Db,
  userId: string,
  year: number,
): Promise<YearReview> {
  const inYear = (y: number) => and(...visible(), dated(y));
  const isVideo = sql<number>`${photos.contentType} LIKE 'video/%'`;
  const month = sql<number>`cast(strftime('%m', ${sortDate} / 1000, 'unixepoch') as integer)`;

  // In the demo, the sample family's hearts and comments count with the guest's.
  const hearted = sql`exists (SELECT 1 FROM ${favorites} WHERE ${and(
    eq(favorites.photoId, photos.id),
    mineOrSample(favorites.userId, userId),
  )})`;
  const commentCount = sql<number>`(SELECT count(*) FROM ${comments} WHERE ${and(
    eq(comments.photoId, photos.id),
    mineOrSample(comments.userId, userId),
  )})`;

  const [kinds, before, byMonth, people, picks, loved] = await Promise.all([
    db
      .select({ video: isVideo, n: sql<number>`count(*)` })
      .from(photos)
      .where(inYear(year))
      .groupBy(isVideo)
      .all(),
    db
      .select({ n: sql<number>`count(*)` })
      .from(photos)
      .where(inYear(year - 1))
      .all(),
    db
      .select({ month, n: sql<number>`count(*)` })
      .from(photos)
      .where(inYear(year))
      .groupBy(month)
      .all(),
    db
      .select({ name: users.name, n: sql<number>`count(*)` })
      .from(photos)
      .innerJoin(users, eq(users.id, photos.uploadedBy))
      .where(inYear(year))
      .groupBy(users.id)
      .orderBy(desc(sql`count(*)`), users.name)
      .all(),
    db
      .select({ id: photos.id, rotation: photos.rotation })
      .from(photos)
      .where(and(inYear(year), eq(photos.hasPreview, true)))
      .orderBy(desc(isFavorite(userId)), desc(hearted), sql`random()`)
      .limit(12)
      .all(),
    db
      .select({
        id: photos.id,
        rotation: photos.rotation,
        comments: commentCount,
      })
      .from(photos)
      .where(and(inYear(year), eq(photos.hasPreview, true), hearted))
      .orderBy(desc(commentCount), desc(sortDate))
      .limit(1)
      .all(),
  ]);

  const months = Array.from({ length: 12 }, () => 0);
  for (const row of byMonth) months[row.month - 1] = row.n;
  const top = loved[0];
  return {
    year,
    photos: kinds.find((k) => !k.video)?.n ?? 0,
    videos: kinds.find((k) => k.video)?.n ?? 0,
    lastYear: before[0]?.n ?? 0,
    months,
    people: people.map((p) => ({ name: p.name, count: p.n })),
    picks,
    mostLoved: top && top.comments > 0 ? top : null,
  };
}

/** The busiest month (0 = January), or null for an empty year. */
export function busiestMonth(months: number[]): number | null {
  let best: number | null = null;
  months.forEach((n, i) => {
    if (n > 0 && (best === null || n > months[best]!)) best = i;
  });
  return best;
}
