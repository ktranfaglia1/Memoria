import type { APIRoute } from "astro";
import { db } from "../../../lib/server/db.ts";
import { randomPhoto } from "../../../lib/server/gallery.ts";
import { json } from "../../../lib/server/http.ts";

/** One photo picked at random, for the "Say cheese" easter egg. */
export const GET: APIRoute = async ({ locals }) =>
  json({ photo: await randomPhoto(db, locals.user!.id) });
