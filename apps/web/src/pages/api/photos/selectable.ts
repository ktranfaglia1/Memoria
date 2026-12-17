import type { APIRoute } from "astro";
import { db } from "../../../lib/server/db.ts";
import { selectable } from "../../../lib/server/gallery.ts";
import { galleryFilter } from "../../../lib/server/gallery-params.ts";
import { json } from "../../../lib/server/http.ts";

/** A whole number of ms from the address, or undefined. */
function time(value: string | null): number | undefined {
  return value && /^-?\d{1,16}$/.test(value) ? Number(value) : undefined;
}

/** Every photo under the gallery's filter, for Select all (`?from=&to=`: a month). */
export const GET: APIRoute = async ({ url, locals }) => {
  const params = url.searchParams;
  return json({
    photos: await selectable(db, locals.user!.id, {
      ...galleryFilter(params),
      from: time(params.get("from")),
      to: time(params.get("to")),
    }),
  });
};
