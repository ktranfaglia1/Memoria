import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { MultipartComplete, PhotoId } from "@memoria/shared";
import { db } from "../../../../lib/server/db.ts";
import { noteUpload } from "../../../../lib/server/home-pc.ts";
import { json, jsonError, readJson } from "../../../../lib/server/http.ts";
import { completeMultipart } from "../../../../lib/server/multipart.ts";

/** POST { parts }: join a large video's parts into the inbox original. */
export const POST: APIRoute = async ({ params, request }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const body = await readJson(request, MultipartComplete);
  if (body instanceof Response) return body;
  try {
    const result = await completeMultipart(db, env.BUCKET, id.data, body.parts);
    if (result === "not_found") return jsonError(404, "Unknown photo.");
    if (result === "no_upload") return jsonError(409, "Upload not started.");
    if (result === "bad_parts")
      return jsonError(400, "Some parts are missing.");
    if (result === "bad_size") {
      return jsonError(422, "The video didn't arrive whole. Try again.");
    }
    await noteUpload(env.HOME_PC);
    return json({ ok: true });
  } catch {
    return jsonError(422, "Couldn't finish the upload. Try again.");
  }
};
