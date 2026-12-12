import type { APIRoute } from "astro";
import { derivativeKey, PhotoId } from "@memoria/shared";
import { roleOf } from "../../../../../../lib/server/admin.ts";
import { db } from "../../../../../../lib/server/db.ts";
import { demoLibrary } from "../../../../../../lib/server/demo-library.ts";

/** A demo photo's thumbnail, for the grid on Admin → Demo. */
export const GET: APIRoute = async ({ locals, params }) => {
  const demo = demoLibrary();
  const id = PhotoId.safeParse(params.id);
  if (
    !demo ||
    !id.success ||
    (await roleOf(db, locals.user!.email)) !== "admin"
  ) {
    return new Response("Not found", { status: 404 });
  }
  const object = await demo.bucket.get(derivativeKey("thumb", id.data));
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=86400",
    },
  });
};
