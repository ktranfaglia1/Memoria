import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { PhotoId } from "@memoria/shared";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError } from "../../../../lib/server/http.ts";
import { startMultipart } from "../../../../lib/server/multipart.ts";

/** POST: start sending a large video in parts (see multipart.ts). */
export const POST: APIRoute = async ({ params }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const result = await startMultipart(db, env.BUCKET, id.data);
  if (result === "not_found") return jsonError(404, "Unknown photo.");
  if (result === "not_needed") {
    return jsonError(400, "This file is small enough to send in one go.");
  }
  if (result === "done") return json({ done: true });
  return json(result);
};
