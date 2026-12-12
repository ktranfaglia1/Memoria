import type { APIRoute } from "astro";
import { roleOf } from "../../../../../lib/server/admin.ts";
import { db } from "../../../../../lib/server/db.ts";
import {
  addDemoPhoto,
  demoLibrary,
} from "../../../../../lib/server/demo-library.ts";
import { json, jsonError } from "../../../../../lib/server/http.ts";

/**
 * Adds one photo to the public demo (Admin → Demo). The browser sends the
 * photo re-encoded three times (original, preview, thumbnail), as JPEGs
 * without metadata, and when it was taken.
 */
export const POST: APIRoute = async ({ locals, request, url }) => {
  if ((await roleOf(db, locals.user!.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  if (request.headers.get("origin") !== url.origin) {
    return jsonError(403, "Forbidden.");
  }
  const demo = demoLibrary();
  if (!demo) return jsonError(404, "Not found.");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, "Expected a form.");
  }
  const bytes = async (name: string) => {
    const part = form.get(name);
    return part instanceof File
      ? new Uint8Array(await part.arrayBuffer())
      : null;
  };
  const [original, preview, thumb] = await Promise.all([
    bytes("original"),
    bytes("preview"),
    bytes("thumb"),
  ]);
  if (!original || !preview || !thumb) {
    return jsonError(400, "Expected an original, preview and thumbnail.");
  }
  const taken = Number(form.get("takenAt"));
  const result = await addDemoPhoto(demo, {
    original,
    preview,
    thumb,
    takenAt: Number.isFinite(taken) && taken > 0 ? taken : null,
  });
  if ("error" in result) return jsonError(422, result.error);
  return json(result, 201);
};
