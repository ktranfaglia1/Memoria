import type { APIRoute } from "astro";
import { PhotoId } from "@memoria/shared";
import { roleOf } from "../../../lib/server/admin.ts";
import { deleteComment } from "../../../lib/server/comments.ts";
import { db } from "../../../lib/server/db.ts";
import { json, jsonError } from "../../../lib/server/http.ts";

/**
 * DELETE /api/comments/<id>: the author, or an admin, removes a comment.
 * (Other sites can't send DELETE with our cookies.)
 */
export const DELETE: APIRoute = async ({ params, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown comment.");
  const user = locals.user!;
  const result = await deleteComment(
    db,
    { id: user.id, isAdmin: (await roleOf(db, user.email)) === "admin" },
    id.data,
  );
  if (result === "missing") return jsonError(404, "Unknown comment.");
  if (result === "forbidden") {
    return jsonError(403, "Only the person who wrote it can delete it.");
  }
  return json({ deleted: true });
};
