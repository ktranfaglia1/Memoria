import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { albums, comments, users } from "./schema.ts";

/**
 * Keeps one visitor (or a script) from filling the public demo, which shares
 * its Cloudflare account with the family site. Generous: nobody looking
 * around should meet these. Everything counted here goes in the nightly
 * reset.
 */
export const GUESTS_A_DAY = 2000;
export const COMMENTS_PER_GUEST = 100;
export const ALBUMS_PER_GUEST = 30;

export const ENTER_PATH = "/api/auth/sign-in/anonymous";

/** Too many changes in the last minute from this visitor's address? */
export async function tooFast(
  request: Request,
  pathname: string,
): Promise<boolean> {
  const limiter =
    pathname === ENTER_PATH ? env.DEMO_ENTER_LIMIT : env.DEMO_CHANGE_LIMIT;
  if (!limiter) return false;
  const key = request.headers.get("cf-connecting-ip") ?? "unknown";
  return !(await limiter.limit({ key })).success;
}

/** Which of a guest's totals a request adds to, if any. */
export function countedAs(
  method: string,
  pathname: string,
): "guests" | "comments" | "albums" | null {
  if (method !== "POST") return null;
  if (pathname === ENTER_PATH) return "guests";
  if (pathname === "/api/albums") return "albums";
  if (/^\/api\/photos\/[a-z2-7]{16}\/comments$/.test(pathname))
    return "comments";
  return null;
}

/** Why a request would go past a total, or null if it's fine. */
export async function overTotal(
  db: Db,
  method: string,
  pathname: string,
  guestId: string | null,
): Promise<string | null> {
  const what = countedAs(method, pathname);
  if (what === "guests") {
    return (await db.$count(users, eq(users.isAnonymous, true))) >= GUESTS_A_DAY
      ? "The demo is full for today. Please try again tomorrow."
      : null;
  }
  if (!guestId) return null;
  if (
    what === "comments" &&
    (await db.$count(comments, eq(comments.userId, guestId))) >=
      COMMENTS_PER_GUEST
  )
    return `A guest can leave ${COMMENTS_PER_GUEST} comments in the demo.`;
  if (
    what === "albums" &&
    (await db.$count(albums, eq(albums.createdBy, guestId))) >= ALBUMS_PER_GUEST
  )
    return `A guest can make ${ALBUMS_PER_GUEST} albums in the demo.`;
  return null;
}
