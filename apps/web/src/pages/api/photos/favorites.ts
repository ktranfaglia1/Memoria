import type { APIRoute } from "astro";
import { FavoritesRequest } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { setFavorites } from "../../../lib/server/gallery.ts";
import { json, readJson } from "../../../lib/server/http.ts";

/** POST { photoIds, favorite }: makes them favorites, or not. */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, FavoritesRequest);
  if (body instanceof Response) return body;
  await setFavorites(db, locals.user!.id, body.photoIds, body.favorite);
  return json({ favorite: body.favorite });
};
