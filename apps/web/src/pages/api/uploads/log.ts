import type { APIRoute } from "astro";
import { roleOf } from "../../../lib/server/admin.ts";
import { db } from "../../../lib/server/db.ts";
import { jsonError } from "../../../lib/server/http.ts";
import { parseLogQuery, uploadLogCsv } from "../../../lib/server/upload-log.ts";

/**
 * An upload log search as a spreadsheet (CSV): the signed-in person's own
 * uploads, or with `?everyone=1` (admins only) everyone's.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const user = locals.user!;
  const everyone = url.searchParams.get("everyone") === "1";
  if (everyone && (await roleOf(db, user.email)) !== "admin") {
    return jsonError(404, "Not found.");
  }
  const csv = await uploadLogCsv(
    db,
    parseLogQuery(url.searchParams),
    everyone ? null : user.id,
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="memoria-uploads.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
};
