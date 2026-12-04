import type { APIRoute } from "astro";
import { PhotoId } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { galleryPage } from "../../../lib/server/gallery.ts";
import { json } from "../../../lib/server/http.ts";

/** The library, newest first, a page at a time (`?cursor=` for the next page, `?album=` for one album). */
export const GET: APIRoute = async ({ url }) => {
  const album = PhotoId.safeParse(url.searchParams.get("album"));
  return json(
    await galleryPage(db, url.searchParams.get("cursor"), {
      albumId: album.success ? album.data : undefined,
    }),
  );
};
