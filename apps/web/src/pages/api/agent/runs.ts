import type { APIRoute } from "astro";
import { AgentRunReport } from "@memoria/shared";
import { lt } from "drizzle-orm";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import { DATABASE_COPY_KEY } from "../../../lib/server/database-copy.ts";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";
import { agentRuns, appMeta } from "../../../lib/server/schema.ts";

const rememberMeta = (key: string, value: number) =>
  db
    .insert(appMeta)
    .values({ key, value: String(value) })
    .onConflictDoUpdate({ target: appMeta.key, set: { value: String(value) } });

const RUN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** The agent's summary of one sync run, shown on the admin page. */
export const POST: APIRoute = async ({ request }) => {
  const tokenId = await requireAgent(request);
  if (tokenId instanceof Response) return tokenId;
  const body = await readJson(request, AgentRunReport);
  if (body instanceof Response) return body;

  const now = Date.now();
  await db.batch([
    db.insert(agentRuns).values({
      tokenId,
      startedAt: Math.min(body.startedAt, now),
      finishedAt: Math.min(body.finishedAt, now),
      saved: body.saved,
      failed: body.failed,
      error: body.error,
      failures: JSON.stringify(body.failures),
      receivedAt: now,
    }),
    db.delete(agentRuns).where(lt(agentRuns.receivedAt, now - RUN_TTL_MS)),
    ...(body.databaseCopyAt
      ? [rememberMeta(DATABASE_COPY_KEY, Math.min(body.databaseCopyAt, now))]
      : []),
  ]);
  return json({ ok: true });
};
