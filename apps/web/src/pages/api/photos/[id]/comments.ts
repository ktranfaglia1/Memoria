import type { APIRoute } from "astro";
import {
  CreateCommentRequest,
  PhotoId,
  type CommentList,
} from "@memoria/shared";
import { roleOf } from "../../../../lib/server/admin.ts";
import { addComment, listComments } from "../../../../lib/server/comments.ts";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";
import { markRead } from "../../../../lib/server/new-comments.ts";

async function viewerOf(user: { id: string; email: string }) {
  return { id: user.id, isAdmin: (await roleOf(db, user.email)) === "admin" };
}

/** GET: a photo's comments, oldest first; they're then no longer new. */
export const GET: APIRoute = async ({ params, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const list = await listComments(db, await viewerOf(locals.user!), id.data);
  if (!list) return jsonError(404, "Unknown photo.");
  if (list.some((comment) => !comment.mine)) {
    await markRead(db, locals.user!.id, id.data);
  }
  const body: CommentList = { comments: list };
  return json(body);
};

/** POST { body }: adds a comment as the signed-in person. */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const body = await readJson(request, CreateCommentRequest);
  if (body instanceof Response) return body;
  const comment = await addComment(
    db,
    await viewerOf(locals.user!),
    id.data,
    body.body,
  );
  if (!comment) return jsonError(404, "Unknown photo.");
  return json(comment, 201);
};
