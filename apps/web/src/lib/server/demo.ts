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

const HOUR_MS = 60 * 60 * 1000;

/** The hour (UTC) the demo is put back the way it started. */
export const DEMO_RESET_HOUR = 8;

/**
 * Hourly: photos a visitor deleted more than an hour ago come back, so one
 * visitor can't empty the demo for the next. Returns how many came back.
 */
export async function restoreDemoPhotos(db: Db, now: number): Promise<number> {
  const result = await db.run(
    sql`UPDATE photos SET deleted_at = NULL, deleted_by = NULL
        WHERE deleted_at IS NOT NULL AND deleted_at <= ${now - HOUR_MS}`,
  );
  return result.meta.changes;
}

/**
 * Daily: everything visitors did is undone. Their accounts go (and with them
 * their sessions, favorites and comments), then their albums, and every
 * deleted photo comes back. The sample family's albums, comments and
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
