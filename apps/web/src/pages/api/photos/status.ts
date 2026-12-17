import type { APIRoute } from "astro";
import { MAX_STATUS_IDS, PhotoId } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { photosById } from "../../../lib/server/gallery.ts";
import { json } from "../../../lib/server/http.ts";

/** `?ids=a,b`: those photos as they are now (saved on the home PC, and so on). */
export const GET: APIRoute = async ({ url, locals }) => {
  const ids = (url.searchParams.get("ids") ?? "")
    .split(",")
    .filter((id) => PhotoId.safeParse(id).success)
    .slice(0, MAX_STATUS_IDS);
  return json({ photos: await photosById(db, locals.user!.id, ids) });
};
