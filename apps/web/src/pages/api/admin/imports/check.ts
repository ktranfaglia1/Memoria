import type { APIRoute } from "astro";
import { ImportCheckRequest } from "@memoria/shared";
import { roleOf } from "../../../../lib/server/admin.ts";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";
import { checkImports } from "../../../../lib/server/imports.ts";

/** POST: which files of an import Memoria already has, or likely has. */
export const POST: APIRoute = async ({ locals, request, url }) => {
  if ((await roleOf(db, locals.user!.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  if (request.headers.get("origin") !== url.origin) {
    return jsonError(403, "Wrong origin.");
  }
  const body = await readJson(request, ImportCheckRequest);
  if (body instanceof Response) return body;
  return json(await checkImports(db, body.files));
};
