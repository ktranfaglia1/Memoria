import type { APIRoute } from "astro";
import { db } from "../../../lib/server/db.ts";
import { galleryNewer, galleryPage } from "../../../lib/server/gallery.ts";
import { galleryFilter } from "../../../lib/server/gallery-params.ts";
import { json } from "../../../lib/server/http.ts";

/**
 * The library, newest first, a page at a time. `?cursor=` for the next
 * (older) page, or `?newer=` for the page just newer than that photo (after
 * jumping to a year). Filters: `?album=<id>`, `?favorites=1`,
 * `?by=<user id>`, `?videos=1`, `?q=<search>`.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const params = url.searchParams;
  const filter = galleryFilter(params);
  const newer = params.get("newer");
  return json(
    newer
      ? await galleryNewer(db, locals.user!.id, newer, filter)
      : await galleryPage(db, locals.user!.id, params.get("cursor"), filter),
  );
};
