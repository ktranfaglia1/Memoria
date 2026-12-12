import type { APIRoute } from "astro";
import { AlbumPhotosRequest, PhotoId } from "@memoria/shared";
import {
  changeAlbumPhotos,
  getAlbum,
  mayChangeAlbum,
} from "../../../../lib/server/albums.ts";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";

/** Adds photos to an album or removes them from it (never deletes photos). */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown album.");
  if (!(await mayChangeAlbum(db, locals.user!.id, id.data))) {
    return jsonError(403, "The sample albums can't be changed in the demo.");
  }
  const body = await readJson(request, AlbumPhotosRequest);
  if (body instanceof Response) return body;
  const changed = await changeAlbumPhotos(
    db,
    id.data,
    locals.user!.id,
    body.action,
    body.photoIds,
  );
  if (changed === null) return jsonError(404, "Unknown album.");
  return json({ changed, album: await getAlbum(db, locals.user!.id, id.data) });
};
