import { and, asc, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { visible } from "./gallery.ts";
import { photos } from "./schema.ts";

/** Library sizes worth a celebration. */
export const MILESTONES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000];

/** How long after a milestone is passed it's still celebrated. */
export const MILESTONE_FRESH_MS = 14 * 86_400_000;

/** The biggest milestone a library of `total` photos has reached, if any. */
export function milestoneFor(total: number): number | null {
  return MILESTONES.findLast((mark) => total >= mark) ?? null;
}

/**
 * The milestone the library passed in the last two weeks, if it did: the
 * photo that made it the 1,000th (say) arrived recently. A library that
 * passed it long ago doesn't celebrate on every new phone.
 */
export async function recentMilestone(
  db: Db,
  now: number = Date.now(),
): Promise<number | null> {
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(photos)
    .where(and(...visible()))
    .all();
  const mark = milestoneFor(n);
  if (!mark) return null;
  const arrived = sql<number>`coalesce(${photos.uploadedAt}, ${photos.createdAt})`;
  const [nth] = await db
    .select({ at: arrived })
    .from(photos)
    .where(and(...visible()))
    .orderBy(asc(arrived), asc(photos.id))
    .limit(1)
    .offset(mark - 1)
    .all();
  return nth && now - nth.at <= MILESTONE_FRESH_MS ? mark : null;
}
