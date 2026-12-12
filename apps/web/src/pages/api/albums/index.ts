import type { APIRoute } from "astro";
import { CreateAlbumRequest, type AlbumList } from "@memoria/shared";
import { createAlbum, listAlbums } from "../../../lib/server/albums.ts";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";

export const GET: APIRoute = async ({ locals }) => {
  const body: AlbumList = { albums: await listAlbums(db, locals.user!.id) };
  return json(body);
};

export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, CreateAlbumRequest);
  if (body instanceof Response) return body;
  return json(await createAlbum(db, locals.user!.id, body.name), 201);
};
