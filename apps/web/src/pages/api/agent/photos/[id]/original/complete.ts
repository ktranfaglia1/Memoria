import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { MultipartComplete, PhotoId } from "@memoria/shared";
import { requireAgent } from "../../../../../../lib/server/agent-auth.ts";
import { db } from "../../../../../../lib/server/db.ts";
import { homePc } from "../../../../../../lib/server/home-pc.ts";
import {
  json,
  jsonError,
  readJson,
} from "../../../../../../lib/server/http.ts";
import { completeMultipart } from "../../../../../../lib/server/multipart.ts";

/** POST { parts }: join an original's parts; it's then viewable for a day. */
export const POST: APIRoute = async ({ params, request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const body = await readJson(request, MultipartComplete);
  if (body instanceof Response) return body;
  try {
    const result = await completeMultipart(
      db,
      env.BUCKET,
      id.data,
      body.parts,
      "restore",
    );
    if (result === "not_found") return jsonError(404, "Unknown photo.");
    if (result === "no_upload") return jsonError(409, "Upload not started.");
    if (result === "bad_parts")
      return jsonError(400, "Some parts are missing.");
    if (result === "bad_size") {
      return jsonError(422, "The file didn't arrive whole. Try again.");
    }
  } catch {
    return jsonError(422, "Couldn't finish the upload. Try again.");
  }
  await homePc(env.HOME_PC).restoreDone(id.data);
  return json({ ok: true });
};
