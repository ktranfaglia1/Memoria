import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { PhotoId } from "@memoria/shared";
import { requireAgent } from "../../../../../../../lib/server/agent-auth.ts";
import { db } from "../../../../../../../lib/server/db.ts";
import { json, jsonError } from "../../../../../../../lib/server/http.ts";
import { putPart } from "../../../../../../../lib/server/multipart.ts";

/** PUT: one part of an original coming back from the home PC. */
export const PUT: APIRoute = async ({ params, request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const length = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isFinite(length)) {
    return jsonError(400, "Part size doesn't match.");
  }
  try {
    const result = await putPart(
      db,
      env.BUCKET,
      id.data,
      Number(params.n),
      request.body,
      length,
      "restore",
    );
    if (result === "not_found") return jsonError(404, "Unknown photo.");
    if (result === "done") return json({ done: true });
    if (result === "no_upload") return jsonError(409, "Upload not started.");
    if (result === "bad_part") return jsonError(400, "No such part.");
    if (result === "bad_length") {
      return jsonError(400, "Part size doesn't match.");
    }
    return json(result);
  } catch {
    return jsonError(422, "Part didn't arrive whole. Try again.");
  }
};
