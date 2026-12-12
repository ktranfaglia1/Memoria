import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { TrashRequest, type TrashResponse } from "@memoria/shared";
import { roleOf } from "../../../lib/server/admin.ts";
import { db } from "../../../lib/server/db.ts";
import { isDemo } from "../../../lib/server/demo.ts";
import { json, jsonError, readJson } from "../../../lib/server/http.ts";
import {
  moveToTrash,
  purgeNow,
  restoreFromTrash,
} from "../../../lib/server/trash.ts";

/**
 * POST { action, photoIds }:
 * - trash: move to Recently deleted (your own uploads; admins, and demo
 *   visitors, any: the demo puts them back within the hour)
 * - restore: put back (anyone)
 * - purge: remove for good now (admins only)
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, TrashRequest);
  if (body instanceof Response) return body;
  const user = locals.user!;
  const isAdmin = (await roleOf(db, user.email)) === "admin";

  let result: TrashResponse;
  if (body.action === "trash") {
    result = await moveToTrash(
      db,
      { id: user.id, isAdmin: isAdmin || isDemo },
      body.photoIds,
    );
  } else if (body.action === "restore") {
    result = {
      changed: await restoreFromTrash(db, body.photoIds),
      notAllowed: 0,
    };
  } else {
    if (!isAdmin) return jsonError(403, "Only an admin can do that.");
    result = {
      changed: await purgeNow(db, env.BUCKET, body.photoIds),
      notAllowed: 0,
    };
  }
  return json(result);
};
