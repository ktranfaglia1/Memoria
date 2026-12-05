import type { APIRoute } from "astro";
import { PhotoId } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { galleryPage, parseUserId } from "../../../lib/server/gallery.ts";
import { json } from "../../../lib/server/http.ts";

/**
 * The library, newest first, a page at a time. `?cursor=` for the next page;
 * filters: `?album=<id>`, `?favorites=1` (the viewer's), `?by=<user id>`.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const album = PhotoId.safeParse(url.searchParams.get("album"));
  return json(
    await galleryPage(db, locals.user!.id, url.searchParams.get("cursor"), {
      albumId: album.success ? album.data : undefined,
      favorites: url.searchParams.get("favorites") === "1",
      uploadedBy: parseUserId(url.searchParams.get("by")) ?? undefined,
    }),
  );
};
