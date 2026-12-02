import type { APIRoute } from "astro";
import { ClientEventsRequest } from "@memoria/shared";
import { recordClientEvents } from "../../lib/server/client-events.ts";
import { db } from "../../lib/server/db.ts";
import { json, readJson } from "../../lib/server/http.ts";

/** Problem reports sent automatically by the uploader (signed-in users only). */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, ClientEventsRequest);
  if (body instanceof Response) return body;

  await recordClientEvents(
    db,
    locals.user!.id,
    request.headers.get("user-agent"),
    body.events,
  );
  return json({ ok: true });
};
