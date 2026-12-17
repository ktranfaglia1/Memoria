import type { APIRoute } from "astro";
import { and, eq, or } from "drizzle-orm";
import { roleOf } from "../../../lib/server/admin.ts";
import { db } from "../../../lib/server/db.ts";
import { visible } from "../../../lib/server/gallery.ts";
import { json, jsonError } from "../../../lib/server/http.ts";
import { photos } from "../../../lib/server/schema.ts";

/**
 * Photos without a thumbnail or preview. Those whose original is only on the
 * home PC (`inCloud: false`) are brought back over the live connection first.
 */
export const GET: APIRoute = async ({ locals }) => {
  if ((await roleOf(db, locals.user!.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  const rows = await db
    .select({
      id: photos.id,
      originalName: photos.originalName,
      inCloud: photos.originalInCloud,
    })
    .from(photos)
    .where(
      and(
        ...visible(locals.user!.id),
        or(eq(photos.hasThumb, false), eq(photos.hasPreview, false)),
      ),
    )
    .limit(500)
    .all();
  return json({ photos: rows });
};
