import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { ImportRequest } from "@memoria/shared";
import { roleOf } from "../../../../lib/server/admin.ts";
import { db } from "../../../../lib/server/db.ts";
import { homePc } from "../../../../lib/server/home-pc.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";
import {
  createImports,
  importStatus,
  isUser,
} from "../../../../lib/server/imports.ts";

/** GET: how many imported photos are waiting for the home PC. */
export const GET: APIRoute = async ({ locals }) => {
  if ((await roleOf(db, locals.user!.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  return json(await importStatus(db));
};

/**
 * POST: records a batch of photos from the import folder (Admin → Import),
 * then asks the home PC to start copying them.
 */
export const POST: APIRoute = async ({ locals, request, url }) => {
  if ((await roleOf(db, locals.user!.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  if (request.headers.get("origin") !== url.origin) {
    return jsonError(403, "Wrong origin.");
  }
  const body = await readJson(request, ImportRequest);
  if (body instanceof Response) return body;

  const adminId = locals.user!.id;
  const creditTo = body.creditTo ?? adminId;
  if (creditTo !== adminId && !(await isUser(db, creditTo))) {
    return jsonError(400, "Unknown person.");
  }

  const result = await createImports(db, adminId, creditTo, body.files);
  if (result.slots.some((slot) => slot.action === "import")) {
    // Best effort: if the PC isn't connected, it copies them when it next is.
    await homePc(env.HOME_PC)
      .syncNow()
      .catch(() => false);
  }
  return json(result);
};
