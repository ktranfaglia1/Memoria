import type { APIRoute } from "astro";
import { PhotoId, UpdateAlbumRequest } from "@memoria/shared";
import {
  deleteAlbum,
  getAlbum,
  mayChangeAlbum,
  updateAlbum,
} from "../../../../lib/server/albums.ts";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";

/** Rename an album or choose its cover. */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown album.");
  if (!(await mayChangeAlbum(db, locals.user!.id, id.data))) {
    return jsonError(403, "The sample albums can't be changed in the demo.");
  }
  const body = await readJson(request, UpdateAlbumRequest);
  if (body instanceof Response) return body;
  if (!(await updateAlbum(db, id.data, body))) {
    return jsonError(404, "Unknown album or photo.");
  }
  return json(await getAlbum(db, locals.user!.id, id.data));
};

/** Deletes the album only; its photos stay in the library. */
export const DELETE: APIRoute = async ({ params, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown album.");
  if (!(await mayChangeAlbum(db, locals.user!.id, id.data))) {
    return jsonError(403, "The sample albums can't be changed in the demo.");
  }
  if (!(await deleteAlbum(db, id.data))) {
    return jsonError(404, "Unknown album.");
  }
  return json({ ok: true });
};
