import type { NewComment } from "@memoria/shared";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { isDemo } from "./demo.ts";
import { visible } from "./gallery.ts";
import { commentReads, comments, photos, users } from "./schema.ts";

/** The most the Photos page lists; "Mark all as read" clears older ones too. */
const LIMIT = 50;

/**
 * Comments by others that `userId` hasn't seen: since they last marked all
 * as read (or joined), on photos whose comments they haven't opened since.
 * None in the demo, where each guest sees only the sample family's and theirs.
 */
export async function newComments(
  db: Db,
  userId: string,
): Promise<NewComment[]> {
  if (isDemo) return [];
  const me = await db
    .select({ seenAt: users.commentsSeenAt, joinedAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (!me) return [];
  return db
    .select({
      id: comments.id,
      photoId: comments.photoId,
      body: comments.body,
      author: users.name,
      createdAt: comments.createdAt,
      hasThumb: photos.hasThumb,
      rotation: photos.rotation,
    })
    .from(comments)
    .innerJoin(photos, eq(photos.id, comments.photoId))
    .leftJoin(users, eq(users.id, comments.userId))
    .where(
      and(
        gt(comments.createdAt, me.seenAt ?? me.joinedAt.getTime()),
        ne(comments.userId, userId),
        sql`NOT EXISTS (SELECT 1 FROM ${commentReads} WHERE ${commentReads.userId} = ${userId} AND ${commentReads.photoId} = ${comments.photoId} AND ${commentReads.readAt} >= ${comments.createdAt})`,
        ...visible(userId),
      ),
    )
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .limit(LIMIT)
    .all();
}

/** `userId` has this photo's comments open. */
export async function markRead(
  db: Db,
  userId: string,
  photoId: string,
  now = Date.now(),
): Promise<void> {
  if (isDemo) return;
  await db
    .insert(commentReads)
    .values({ userId, photoId, readAt: now })
    .onConflictDoUpdate({
      target: [commentReads.userId, commentReads.photoId],
      set: { readAt: now },
    });
}

/** "Mark all as read", up to the newest one they were shown. */
export async function markAllRead(
  db: Db,
  userId: string,
  upTo: number,
): Promise<void> {
  const seenAt = Math.min(upTo, Date.now());
  await db
    .update(users)
    .set({
      commentsSeenAt: sql`max(coalesce(${users.commentsSeenAt}, 0), ${seenAt})`,
    })
    .where(eq(users.id, userId));
}
