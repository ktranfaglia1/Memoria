import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { PhotoId, type RestoreResponse } from "@memoria/shared";
import { z } from "zod";
import { db } from "../../../../lib/server/db.ts";
import { homePc } from "../../../../lib/server/home-pc.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";
import { restoreCheck } from "../../../../lib/server/restores.ts";

/**
 * POST {}: bring this original back from the home PC for a day. The viewer
 * calls it again every few seconds until the state is ready or failed.
 */
export const POST: APIRoute = async ({ params, request }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const body = await readJson(request, z.object({}));
  if (body instanceof Response) return body;

  const check = await restoreCheck(db, id.data);
  if (check.state === "not_found") return jsonError(404, "Unknown photo.");
  if (check.state === "ready")
    return json({ state: "ready" } satisfies RestoreResponse);
  const ask = await homePc(env.HOME_PC).requestRestore(check.command);
  return json(ask satisfies RestoreResponse);
};
