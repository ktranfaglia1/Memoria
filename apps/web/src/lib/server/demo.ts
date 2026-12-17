import { env } from "cloudflare:workers";
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Db } from "./db.ts";

/**
 * The public demo is this same code deployed as its own Worker
 * (`CLOUDFLARE_ENV=demo`, see wrangler.jsonc) with its own D1 database and R2
 * bucket of sample photos, and no home PC or email bindings. Visitors enter
 * as anonymous guests. These rules keep them to what a guest can try.
 */
export const isDemo = env.DEMO === "true";

/** The demo's address, for the sign-in page of the family site. */
export const demoUrl = env.DEMO_URL ?? null;

/**
 * In the demo, the family site's address: only a link, for the way back after
 * an admin chose "View as a guest" (`?from=family`).
 */
export const familyUrl = env.FAMILY_URL ?? null;

/**
 * In the demo, albums and comments a visitor makes are theirs alone: other
 * visitors see only their own and the sample family's. `column` is the
 * creator's user id. Undefined (no condition) outside the demo.
 */
export function mineOrSample(
  column: SQLWrapper,
  viewerId: string,
): SQL | undefined {
  if (!isDemo) return undefined;
  return sql`(${column} = ${viewerId} OR ${column} NOT IN (SELECT id FROM users WHERE is_anonymous = 1))`;
}

/**
 * In the demo, a photo a guest deleted is gone for that guest only. `photoId`
 * is the photo's id column. Undefined (no condition) outside the demo.
 */
export function notDeletedBy(
  viewerId: string,
  photoId: SQLWrapper,
): SQL | undefined {
  if (!isDemo) return undefined;
  return sql`NOT EXISTS (SELECT 1 FROM guest_marks g
    WHERE g.user_id = ${viewerId} AND g.photo_id = ${photoId} AND g.kind = 'deleted')`;
}

/**
 * Which rows of `favorites` make a photo a favorite for `viewerId`. On the
 * family site, anybody's. In the demo, the guest's own and the sample
 * family's, except on photos the guest un-hearted.
 *
 * (Columns are spelled out because Drizzle drops a column's table name in
 * the fields of a one-table select, where this is used inside a subquery.)
 */
export function heartsFor(viewerId: string): SQL {
  if (!isDemo) return sql`1`;
  return sql`(favorites.user_id = ${viewerId}
    OR (favorites.user_id NOT IN (SELECT id FROM users WHERE is_anonymous = 1)
      AND NOT EXISTS (SELECT 1 FROM guest_marks g
        WHERE g.user_id = ${viewerId} AND g.photo_id = favorites.photo_id AND g.kind = 'unhearted')))`;
}

/** D1 allows at most 100 bound values in a statement. */
const IDS_AT_ONCE = 50;

/** Marks sample photos for one guest. Returns how many are newly marked. */
export async function markForGuest(
  db: Db,
  guestId: string,
  kind: "deleted" | "unhearted",
  photoIds: string[],
): Promise<number> {
  let changed = 0;
  const ids = [...new Set(photoIds)];
  for (let i = 0; i < ids.length; i += IDS_AT_ONCE) {
    const result = await db.run(sql`
      INSERT OR IGNORE INTO guest_marks (user_id, photo_id, kind, created_at)
      SELECT ${guestId}, id, ${kind}, ${Date.now()} FROM photos
      WHERE id IN ${ids.slice(i, i + IDS_AT_ONCE)}`);
    changed += result.meta.changes;
  }
  return changed;
}

/** Takes those marks off again. Returns how many there were. */
export async function unmarkForGuest(
  db: Db,
  guestId: string,
  kind: "deleted" | "unhearted",
  photoIds: string[],
): Promise<number> {
  let changed = 0;
  const ids = [...new Set(photoIds)];
  for (let i = 0; i < ids.length; i += IDS_AT_ONCE) {
    const result = await db.run(sql`
      DELETE FROM guest_marks
      WHERE user_id = ${guestId} AND kind = ${kind}
        AND photo_id IN ${ids.slice(i, i + IDS_AT_ONCE)}`);
    changed += result.meta.changes;
  }
  return changed;
}

/**
 * Daily: everything visitors did is undone. Their accounts go (and with them
 * their sessions, favorites, comments and guest_marks, so what they deleted is
 * back for good), then their albums. The sample family's albums, comments and
 * favorites stay as seeded: visitors can't change them.
 */
export async function resetDemo(db: Db): Promise<void> {
  const guests = sql`(SELECT id FROM users WHERE is_anonymous = 1)`;
  await db.batch([
    db.run(sql`DELETE FROM album_photos WHERE added_by IN ${guests}`),
    db.run(sql`DELETE FROM albums WHERE created_by IN ${guests}`),
    db.run(sql`UPDATE photos SET deleted_at = NULL, deleted_by = NULL`),
    db.run(sql`DELETE FROM client_events`),
    db.run(sql`DELETE FROM verifications`),
    db.run(sql`DELETE FROM users WHERE id IN ${guests}`),
  ]);
}
