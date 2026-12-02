import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { UploadRequest, type UploadResponse } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";
import {
  clearStalePending,
  createUploads,
} from "../../../lib/server/uploads.ts";

/** Step 1 of an upload: say which files to send, skip duplicates, enforce the cap. */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = await readJson(request, UploadRequest);
  if (body instanceof Response) return body;

  await clearStalePending(db, env.BUCKET);
  const slots = await createUploads(db, locals.user!.id, body.files);
  const response: UploadResponse = { slots };
  return json(response);
};
