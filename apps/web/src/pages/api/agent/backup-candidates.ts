import type { APIRoute } from "astro";
import type { BackupCandidatesResponse } from "@memoria/shared";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import { backupCandidates, backupSample } from "../../../lib/server/backups.ts";
import { db } from "../../../lib/server/db.ts";
import { json } from "../../../lib/server/http.ts";

/**
 * Photos on the library drive that no backup holds yet, or with
 * `?sample=<n>` a few random backed-up photos for a test restore.
 */
export const GET: APIRoute = async ({ request, url }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;

  const sample = Number(url.searchParams.get("sample"));
  const body: BackupCandidatesResponse = {
    photos:
      Number.isInteger(sample) && sample > 0
        ? await backupSample(db, Math.min(sample, 50))
        : await backupCandidates(db),
  };
  return json(body);
};
