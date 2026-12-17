import type { APIRoute } from "astro";
import { DatesRequest } from "@memoria/shared";
import { roleOf } from "../../../lib/server/admin.ts";
import { changeDates } from "../../../lib/server/dates.ts";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";

/**
 * POST { photoIds, change }: corrects when photos were taken (your own
 * uploads; admins, any). Not in the demo, where it would reach other guests.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, DatesRequest);
  if (body instanceof Response) return body;
  const user = locals.user!;
  const isAdmin = (await roleOf(db, user.email)) === "admin";
  return json(await changeDates(db, { id: user.id, isAdmin }, body));
};
