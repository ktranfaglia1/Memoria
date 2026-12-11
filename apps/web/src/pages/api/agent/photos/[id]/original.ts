import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { PhotoId, inboxKey } from "@memoria/shared";
import { requireAgent } from "../../../../../lib/server/agent-auth.ts";
import { db } from "../../../../../lib/server/db.ts";
import { homePc } from "../../../../../lib/server/home-pc.ts";
import { json, jsonError } from "../../../../../lib/server/http.ts";
import { putRestored } from "../../../../../lib/server/restores.ts";

/** Streams an original from the R2 inbox to the home PC. */
export const GET: APIRoute = async ({ params, request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;

  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");

  const object = await env.BUCKET.get(inboxKey(id.data));
  if (!object) return jsonError(404, "Original not in the cloud inbox.");

  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(object.size),
      "Cache-Control": "no-store",
    },
  });
};

/**
 * PUT: the home PC sends back an original that was only on its drive, after
 * someone asked for it (see restores.ts). Larger files use original/parts.
 */
export const PUT: APIRoute = async ({ params, request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;

  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");
  const length = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isFinite(length)) {
    return jsonError(400, "Size doesn't match.");
  }
  let result;
  try {
    result = await putRestored(db, env.BUCKET, id.data, request.body, length);
  } catch {
    return jsonError(422, "The file didn't arrive whole. Try again.");
  }
  if (result === "not_found") return jsonError(404, "Unknown photo.");
  if (result === "bad_length") return jsonError(400, "Size doesn't match.");
  if (result === "use_parts") return jsonError(400, "Send this file in parts.");
  if (result === "bad_hash") {
    return jsonError(422, "The file didn't match its hash. Try again.");
  }
  await homePc(env.HOME_PC).restoreDone(id.data);
  return json({ ok: true });
};
