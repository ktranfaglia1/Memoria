import type { APIRoute } from "astro";
import { PhotoId } from "@memoria/shared";
import { db } from "../../../../lib/server/db.ts";
import { setFavorite } from "../../../../lib/server/gallery.ts";
import { json, jsonError } from "../../../../lib/server/http.ts";

/**
 * PUT /api/photos/<id>/favorite hearts a photo for the signed-in person;
 * DELETE removes the heart. (Other sites can't send PUT or DELETE with our
 * cookies: browsers only allow that same-origin.)
 */
async function change(
  params: Record<string, string | undefined>,
  userId: string,
  favorite: boolean,
): Promise<Response> {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  if (!(await setFavorite(db, userId, id.data, favorite))) {
    return jsonError(404, "Unknown photo.");
  }
  return json({ favorite });
}

export const PUT: APIRoute = ({ params, locals }) =>
  change(params, locals.user!.id, true);

export const DELETE: APIRoute = ({ params, locals }) =>
  change(params, locals.user!.id, false);
