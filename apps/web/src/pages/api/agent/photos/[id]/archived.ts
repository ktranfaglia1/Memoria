import type { APIRoute } from "astro";
import { ArchivedRequest, PhotoId } from "@memoria/shared";
import { eq } from "drizzle-orm";
import { requireAgent } from "../../../../../lib/server/agent-auth.ts";
import { db } from "../../../../../lib/server/db.ts";
import { json, jsonError, readJson } from "../../../../../lib/server/http.ts";
import { photos } from "../../../../../lib/server/schema.ts";

/**
 * The home PC saved this photo (from the cloud, or from its import folder)
 * and verified its hash. A cloud original is kept until a WD backup also
 * includes the photo.
 */
export const POST: APIRoute = async ({ params, request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;

  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const body = await readJson(request, ArchivedRequest);
  if (body instanceof Response) return body;

  const photo = await db
    .select()
    .from(photos)
    .where(eq(photos.id, id.data))
    .get();
  if (!photo) return jsonError(404, "Unknown photo.");
  if (body.sha256 !== photo.sha256) {
    return jsonError(409, "Hash doesn't match the uploaded photo.");
  }
  if (!body.drivePath.includes(`_${photo.id}.`)) {
    return jsonError(400, "Drive path doesn't name this photo.");
  }
  if (photo.status === "pending")
    return jsonError(409, "Upload hasn't finished.");

  // Idempotent: a repeat (e.g. after a lost response) changes nothing.
  // Imports arrive from the PC's import folder rather than the cloud.
  if (photo.status === "in_cloud" || photo.status === "importing") {
    await db
      .update(photos)
      .set({
        status: "on_drive",
        drivePath: body.drivePath,
        // A date corrected in Memoria meanwhile stays.
        ...(photo.dateFixed
          ? { fileTakenAt: body.takenAt }
          : { takenAt: body.takenAt }),
        archivedAt: Date.now(),
        importPath: null,
      })
      .where(eq(photos.id, photo.id));
  }
  return json({ ok: true });
};
