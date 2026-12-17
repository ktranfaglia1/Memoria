import type { DatesRequest, DatesResponse } from "@memoria/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { sortDate, visible } from "./gallery.ts";
import { photos } from "./schema.ts";

/** D1 allows at most 100 bound values in a statement. */
const IDS_AT_ONCE = 50;
const DAY = 24 * 60 * 60 * 1000;
/** Before photography: surely a typing mistake. */
export const EARLIEST = Date.UTC(1800, 0, 1);

/**
 * Corrects when photos were taken: one date for them all, each moved by the
 * same amount, or back to what the file says. People may change what they
 * uploaded; admins, anything. Only Memoria's own record changes.
 */
export async function changeDates(
  db: Db,
  viewer: { id: string; isAdmin: boolean },
  { photoIds, change }: DatesRequest,
  now = Date.now(),
): Promise<DatesResponse> {
  const ids = [...new Set(photoIds)];
  // A day's leeway: it's tomorrow already somewhere.
  const latest = now + DAY;
  const date =
    change.to === "date"
      ? sql<number>`${change.takenAt}`
      : change.to === "shift"
        ? sql<number>`${sortDate} + ${change.by}`
        : null;
  let found = 0;
  let allowed = 0;
  let changed = 0;
  for (let i = 0; i < ids.length; i += IDS_AT_ONCE) {
    const some = and(
      inArray(photos.id, ids.slice(i, i + IDS_AT_ONCE)),
      ...visible(viewer.id),
    );
    const theirs = viewer.isAdmin
      ? some
      : and(some, eq(photos.uploadedBy, viewer.id));
    const counts = await db.batch([
      db
        .select({ n: sql<number>`count(*)` })
        .from(photos)
        .where(some),
      db
        .select({ n: sql<number>`count(*)` })
        .from(photos)
        .where(theirs),
    ]);
    found += counts[0][0]?.n ?? 0;
    allowed += counts[1][0]?.n ?? 0;
    const result = date
      ? await db
          .update(photos)
          .set({
            // The right-hand sides all see the row as it was.
            fileTakenAt: sql`CASE WHEN ${photos.dateFixed} = 1 THEN ${photos.fileTakenAt} ELSE ${photos.takenAt} END`,
            takenAt: date,
            dateFixed: true,
          })
          .where(and(theirs, sql`${date} BETWEEN ${EARLIEST} AND ${latest}`))
      : await db
          .update(photos)
          .set({
            takenAt: sql`${photos.fileTakenAt}`,
            fileTakenAt: null,
            dateFixed: false,
          })
          .where(and(theirs, eq(photos.dateFixed, true)));
    changed += result.meta.changes;
  }
  return { changed, notAllowed: found - allowed };
}
