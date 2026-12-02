import type { APIRoute } from "astro";
import { and, eq, ne, or } from "drizzle-orm";
import { roleOf } from "../../../lib/server/admin.ts";
import { db } from "../../../lib/server/db.ts";
import { json, jsonError } from "../../../lib/server/http.ts";
import { photos } from "../../../lib/server/schema.ts";

/** Photos without a thumbnail or preview whose original is still in the cloud. */
export const GET: APIRoute = async ({ locals }) => {
  if ((await roleOf(db, locals.user!.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  const rows = await db
    .select({ id: photos.id, originalName: photos.originalName })
    .from(photos)
    .where(
      and(
        ne(photos.status, "pending"),
        eq(photos.originalInCloud, true),
        or(eq(photos.hasThumb, false), eq(photos.hasPreview, false)),
      ),
    )
    .limit(500)
    .all();
  return json({ photos: rows });
};
