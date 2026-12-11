import type { APIRoute } from "astro";
import { PhotoId, type SlideshowResponse } from "@memoria/shared";
import { db } from "../../lib/server/db.ts";
import { parseUserId, slideshowPhotos } from "../../lib/server/gallery.ts";
import { json } from "../../lib/server/http.ts";

/**
 * A slideshow's photos, oldest first. Same filters as the gallery
 * (`?album=`, `?favorites=1`, `?by=`), plus `?year=2019` or `?onthisday=1`.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const params = url.searchParams;
  const album = PhotoId.safeParse(params.get("album"));
  const year = Number(params.get("year"));
  const body: SlideshowResponse = {
    slides: await slideshowPhotos(db, locals.user!.id, {
      albumId: album.success ? album.data : undefined,
      favorites: params.get("favorites") === "1",
      uploadedBy: parseUserId(params.get("by")) ?? undefined,
      year:
        Number.isInteger(year) && year > 1800 && year < 3000 ? year : undefined,
      onThisDay: params.get("onthisday") === "1",
    }),
  };
  return json(body);
};
