import type { APIRoute } from "astro";
import { PhotoId } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import {
  galleryNewer,
  galleryPage,
  parseUserId,
} from "../../../lib/server/gallery.ts";
import { json } from "../../../lib/server/http.ts";

/**
 * The library, newest first, a page at a time. `?cursor=` for the next
 * (older) page, or `?newer=` for the page just newer than that photo (after
 * jumping to a year). Filters: `?album=<id>`, `?favorites=1` (the viewer's),
 * `?by=<user id>`.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const params = url.searchParams;
  const album = PhotoId.safeParse(params.get("album"));
  const filter = {
    albumId: album.success ? album.data : undefined,
    favorites: params.get("favorites") === "1",
    uploadedBy: parseUserId(params.get("by")) ?? undefined,
  };
  const newer = params.get("newer");
  return json(
    newer
      ? await galleryNewer(db, locals.user!.id, newer, filter)
      : await galleryPage(db, locals.user!.id, params.get("cursor"), filter),
  );
};
