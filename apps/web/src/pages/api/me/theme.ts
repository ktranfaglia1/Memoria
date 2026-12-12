import type { APIRoute } from "astro";
import { z } from "zod";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";
import { saveTheme, Theme } from "../../../lib/server/preferences.ts";

/**
 * Saves the account menu's light or dark choice to the signed-in person's
 * account, so it follows them to every device. (Not in the demo: a guest's
 * choice stays on their device, and the demo's middleware blocks this.)
 */
export const PUT: APIRoute = async ({ locals, request }) => {
  const body = await readJson(request, z.object({ theme: Theme }));
  if (body instanceof Response) return body;
  await saveTheme(db, locals.user!.id, body.theme);
  return json({ theme: body.theme });
};
