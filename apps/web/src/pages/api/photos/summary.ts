import type { APIRoute } from "astro";
import type { GallerySummary } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { libraryOverview, uploaders } from "../../../lib/server/gallery.ts";
import { galleryFilter } from "../../../lib/server/gallery-params.ts";
import { json } from "../../../lib/server/http.ts";
import { summaryLine } from "../../../lib/server/summary.ts";

/** The count under the Photos heading, after photos come or go. */
export const GET: APIRoute = async ({ url, locals }) => {
  const filter = galleryFilter(url.searchParams);
  const [{ span, years }, people] = await Promise.all([
    libraryOverview(db, locals.user!.id, filter),
    filter.uploadedBy ? uploaders(db, locals.user!.id) : [],
  ]);
  const body: GallerySummary = {
    summary: summaryLine(
      span,
      {
        favorites: filter.favorites,
        byName: people.find((p) => p.id === filter.uploadedBy)?.name,
        search: filter.search,
      },
      new Date().getUTCFullYear(),
    ),
    years,
  };
  return json(body);
};
