import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import {
  DERIVATIVES,
  DerivativeKind,
  PhotoId,
  derivativeKey,
  inboxKey,
} from "@memoria/shared";
import { eq } from "drizzle-orm";
import { roleOf } from "../../../../lib/server/admin.ts";
import { db } from "../../../../lib/server/db.ts";
import { json, jsonError } from "../../../../lib/server/http.ts";
import { parseRange } from "../../../../lib/server/range.ts";
import { photos } from "../../../../lib/server/schema.ts";

/**
 * GET /api/photos/<id>/thumb | preview | original
 *   Thumbnails and previews are cached by the browser; originals stream from
 *   the R2 inbox while they are still there (`?download` saves the file).
 * PUT /api/photos/<id>/thumb | preview
 *   A JPEG made in the browser. Preview uploads also send ?w=&h=.
 */
export const GET: APIRoute = async ({ params, request, url }) => {
  const id = PhotoId.safeParse(params.id);
  if (!id.success) return jsonError(404, "Unknown photo.");

  if (params.file === "original") {
    const photo = await db
      .select({
        originalInCloud: photos.originalInCloud,
        contentType: photos.contentType,
        originalName: photos.originalName,
      })
      .from(photos)
      .where(eq(photos.id, id.data))
      .get();
    if (!photo) return jsonError(404, "Unknown photo.");
    if (!photo.originalInCloud) {
      return jsonError(409, "The original is only on the home PC.");
    }
    const key = inboxKey(id.data);
    const disposition = url.searchParams.has("download")
      ? "attachment"
      : "inline";
    const headers = new Headers({
      "Content-Type": photo.contentType,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(photo.originalName)}`,
      "Cache-Control": "private, max-age=3600",
      "Accept-Ranges": "bytes",
    });

    // Video players (Safari above all) fetch byte ranges to start and seek.
    const rangeHeader = request.headers.get("range");
    if (rangeHeader) {
      const head = await env.BUCKET.head(key);
      if (!head) return jsonError(409, "The original is only on the home PC.");
      const range = parseRange(rangeHeader, head.size);
      if (!range) {
        headers.set("Content-Range", `bytes */${head.size}`);
        return new Response(null, { status: 416, headers });
      }
      const object = await env.BUCKET.get(key, {
        range: { offset: range.start, length: range.end - range.start + 1 },
      });
      if (!object)
        return jsonError(409, "The original is only on the home PC.");
      headers.set(
        "Content-Range",
        `bytes ${range.start}-${range.end}/${head.size}`,
      );
      headers.set("Content-Length", String(range.end - range.start + 1));
      return new Response(object.body, { status: 206, headers });
    }

    const object = await env.BUCKET.get(key);
    if (!object) return jsonError(409, "The original is only on the home PC.");
    headers.set("Content-Length", String(object.size));
    return new Response(object.body, { headers });
  }

  const kind = DerivativeKind.safeParse(params.file);
  if (!kind.success) return jsonError(404, "Not found.");
  const object = await env.BUCKET.get(derivativeKey(kind.data, id.data), {
    onlyIf: request.headers,
  });
  if (!object) return jsonError(404, "No image yet.");
  const headers = new Headers({
    ETag: object.httpEtag,
    // Private: behind sign-in, so only the browser may cache it.
    "Cache-Control": "private, max-age=604800",
  });
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  headers.set("Content-Type", "image/jpeg");
  headers.set("Content-Length", String(object.size));
  return new Response(object.body, { headers });
};

/** Anyone may replace a just-added photo's images (two people sent it at once). */
const JUST_ADDED_MS = 60 * 60 * 1000;

export const PUT: APIRoute = async ({ params, request, url, locals }) => {
  const id = PhotoId.safeParse(params.id);
  const kind = DerivativeKind.safeParse(params.file);
  if (!id.success || !kind.success) return jsonError(404, "Not found.");

  const photo = await db
    .select({
      status: photos.status,
      uploadedBy: photos.uploadedBy,
      uploadedAt: photos.uploadedAt,
      hasThumb: photos.hasThumb,
      hasPreview: photos.hasPreview,
    })
    .from(photos)
    .where(eq(photos.id, id.data))
    .get();
  if (!photo || photo.status === "pending") {
    return jsonError(404, "Unknown photo.");
  }
  // A missing image anyone may make. Replacing one (turning the photo) is
  // for whoever added it, or an admin, as in rotation.ts.
  const user = locals.user!;
  const exists = kind.data === "thumb" ? photo.hasThumb : photo.hasPreview;
  if (
    exists &&
    photo.uploadedBy !== user.id &&
    (photo.uploadedAt ?? 0) < Date.now() - JUST_ADDED_MS &&
    (await roleOf(db, user.email)) !== "admin"
  ) {
    return jsonError(403, "Only whoever added it, or an admin, can change it.");
  }

  const length = Number(request.headers.get("content-length"));
  if (
    !request.body ||
    !(length > 0) ||
    length > DERIVATIVES[kind.data].maxBytes
  ) {
    return jsonError(400, "Missing or too large.");
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== length || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return jsonError(400, "Expected a JPEG.");
  }

  await env.BUCKET.put(derivativeKey(kind.data, id.data), bytes, {
    httpMetadata: { contentType: "image/jpeg" },
  });

  const dimension = (name: string) => {
    const value = Number(url.searchParams.get(name));
    return Number.isInteger(value) && value > 0 && value <= 100_000
      ? value
      : null;
  };
  await db
    .update(photos)
    .set(
      kind.data === "thumb"
        ? { hasThumb: true }
        : {
            hasPreview: true,
            width: dimension("w"),
            height: dimension("h"),
            // Videos: their length in ms (up to a day).
            ...(url.searchParams.has("d") && dimension("d") !== null
              ? { durationMs: Math.min(dimension("d")!, 86_400_000) }
              : {}),
          },
    )
    .where(eq(photos.id, id.data));
  return json({ ok: true });
};
