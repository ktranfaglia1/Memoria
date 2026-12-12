import { and, sql } from "drizzle-orm";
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
 * photo that made it the 1,000th (say) arrived recently, which is when fewer
 * than 1,000 had arrived before then. A library that passed it long ago
 * doesn't celebrate on every new phone. One count, no sorting.
 */
export async function recentMilestone(
  db: Db,
  now: number = Date.now(),
): Promise<number | null> {
  const arrived = sql<number>`coalesce(${photos.uploadedAt}, ${photos.createdAt})`;
  const [row] = await db
    .select({
      total: sql<number>`count(*)`,
      before: sql<number>`coalesce(sum(${arrived} < ${now - MILESTONE_FRESH_MS}), 0)`,
    })
    .from(photos)
    .where(and(...visible()))
    .all();
  return crossedSince(row?.total ?? 0, row?.before ?? 0);
}

/**
 * The milestone reached by `total` photos but not by the `before` that had
 * arrived at the start of the window, if any.
 */
export function crossedSince(total: number, before: number): number | null {
  const mark = milestoneFor(total);
  return mark !== null && before < mark ? mark : null;
}
