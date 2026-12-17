import { newPhotoId, type PhotoComment } from "@memoria/shared";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { mineOrSample } from "./demo.ts";
import { visible } from "./gallery.ts";
import { comments, photos, users } from "./schema.ts";

export interface Viewer {
  id: string;
  isAdmin: boolean;
}

/** A photo's comments, oldest first, as `viewer` sees them. Null if no such photo. */
export async function listComments(
  db: Db,
  viewer: Viewer,
  photoId: string,
): Promise<PhotoComment[] | null> {
  if (!(await photoExists(db, viewer.id, photoId))) return null;
  const rows = await db
    .select({
      id: comments.id,
      body: comments.body,
      userId: comments.userId,
      author: users.name,
      createdAt: comments.createdAt,
    })
    .from(comments)
    .leftJoin(users, eq(users.id, comments.userId))
    // In the demo, other visitors' comments are hidden.
    .where(
      and(
        eq(comments.photoId, photoId),
        mineOrSample(comments.userId, viewer.id),
      ),
    )
    .orderBy(asc(comments.createdAt), asc(comments.id))
    .all();
  return rows.map((row) => toComment(row, viewer));
}

/** Adds a comment (body already validated). Null if no such photo. */
export async function addComment(
  db: Db,
  viewer: Viewer,
  photoId: string,
  body: string,
): Promise<PhotoComment | null> {
  if (!(await photoExists(db, viewer.id, photoId))) return null;
  const row = {
    id: newPhotoId(),
    photoId,
    userId: viewer.id,
    body,
    createdAt: Date.now(),
  };
  await db.insert(comments).values(row);
  const author = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, viewer.id))
    .get();
  return toComment({ ...row, author: author?.name ?? null }, viewer);
}

/**
 * Deletes a comment its author or an admin asked to delete.
 * "missing" if there is no such comment, "forbidden" if it isn't theirs.
 */
export async function deleteComment(
  db: Db,
  viewer: Viewer,
  id: string,
): Promise<"deleted" | "missing" | "forbidden"> {
  const comment = await db
    .select({ userId: comments.userId })
    .from(comments)
    .where(eq(comments.id, id))
    .get();
  if (!comment) return "missing";
  if (!canDelete(comment.userId, viewer)) return "forbidden";
  await db.delete(comments).where(eq(comments.id, id));
  return "deleted";
}

export function canDelete(authorId: string, viewer: Viewer): boolean {
  return authorId === viewer.id || viewer.isAdmin;
}

function toComment(
  row: {
    id: string;
    body: string;
    userId: string;
    author: string | null;
    createdAt: number;
  },
  viewer: Viewer,
): PhotoComment {
  return {
    id: row.id,
    body: row.body,
    author: row.author,
    createdAt: row.createdAt,
    mine: row.userId === viewer.id,
    canDelete: canDelete(row.userId, viewer),
  };
}

async function photoExists(
  db: Db,
  viewerId: string,
  photoId: string,
): Promise<boolean> {
  const photo = await db
    .select({ id: photos.id })
    .from(photos)
    .where(and(eq(photos.id, photoId), ...visible(viewerId)))
    .get();
  return Boolean(photo);
}
