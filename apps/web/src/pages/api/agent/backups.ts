import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { BackupReport } from "@memoria/shared";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import { recordBackup } from "../../../lib/server/backups.ts";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";

/** A finished backup or test restore. See recordBackup for what follows. */
export const POST: APIRoute = async ({ request }) => {
  const tokenId = await requireAgent(request);
  if (tokenId instanceof Response) return tokenId;
  const body = await readJson(request, BackupReport);
  if (body instanceof Response) return body;
  return json(await recordBackup(db, env.BUCKET, tokenId, body));
};
