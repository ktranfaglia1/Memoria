import type { APIRoute } from "astro";
import { PhotoId, UpdateAlbumRequest } from "@memoria/shared";
import {
  deleteAlbum,
  getAlbum,
  updateAlbum,
} from "../../../../lib/server/albums.ts";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";

/** Rename an album or choose its cover. */
export const PATCH: APIRoute = async ({ params, request }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown album.");
  const body = await readJson(request, UpdateAlbumRequest);
  if (body instanceof Response) return body;
  if (!(await updateAlbum(db, id.data, body))) {
    return jsonError(404, "Unknown album or photo.");
  }
  return json(await getAlbum(db, id.data));
};

/** Deletes the album only; its photos stay in the library. */
export const DELETE: APIRoute = async ({ params }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success || !(await deleteAlbum(db, id.data))) {
    return jsonError(404, "Unknown album.");
  }
  return json({ ok: true });
};
