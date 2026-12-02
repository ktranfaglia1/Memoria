import type { APIRoute } from "astro";
import { db } from "../../../lib/server/db.ts";
import { galleryPage } from "../../../lib/server/gallery.ts";
import { json } from "../../../lib/server/http.ts";

/** The library, newest first, a page at a time (`?cursor=` for the next page). */
export const GET: APIRoute = async ({ url }) =>
  json(await galleryPage(db, url.searchParams.get("cursor")));
