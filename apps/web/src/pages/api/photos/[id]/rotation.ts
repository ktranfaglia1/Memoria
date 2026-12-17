import type { APIRoute } from "astro";
import { PhotoId, RotationRequest } from "@memoria/shared";
import { and, eq } from "drizzle-orm";
import { roleOf } from "../../../../lib/server/admin.ts";
import { db } from "../../../../lib/server/db.ts";
import { visible } from "../../../../lib/server/gallery.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";
import { photos } from "../../../../lib/server/schema.ts";

/**
 * POST { rotation }: how far the photo is now turned, after the browser
 * replaced its thumbnail and preview. Whoever added it, or an admin.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const body = await readJson(request, RotationRequest);
  if (body instanceof Response) return body;

  const photo = await db
    .select({ uploadedBy: photos.uploadedBy })
    .from(photos)
    .where(and(eq(photos.id, id.data), ...visible(locals.user!.id)))
    .get();
  if (!photo) return jsonError(404, "Unknown photo.");
  const user = locals.user!;
  if (
    photo.uploadedBy !== user.id &&
    (await roleOf(db, user.email)) !== "admin"
  ) {
    return jsonError(403, "Only whoever added it, or an admin, can turn it.");
  }

  await db
    .update(photos)
    .set({ rotation: body.rotation })
    .where(eq(photos.id, id.data));
  return json({ ok: true });
};
