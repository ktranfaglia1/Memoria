import type { APIRoute } from "astro";
import { CommentsSeenRequest } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";
import { markAllRead } from "../../../lib/server/new-comments.ts";

/** POST { upTo }: every comment up to then has been seen. */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, CommentsSeenRequest);
  if (body instanceof Response) return body;
  await markAllRead(db, locals.user!.id, body.upTo);
  return json({ ok: true });
};
