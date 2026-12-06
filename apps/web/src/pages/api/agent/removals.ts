import type { APIRoute } from "astro";
import {
  ConfirmRemovalsRequest,
  type AgentRemovalsResponse,
} from "@memoria/shared";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import { db } from "../../../lib/server/db.ts";
import { json, readJson } from "../../../lib/server/http.ts";
import { confirmRemovals, pendingRemovals } from "../../../lib/server/trash.ts";

/** GET: originals of photos removed for good, for the PC to move aside. */
export const GET: APIRoute = async ({ request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;
  const body: AgentRemovalsResponse = { removals: await pendingRemovals(db) };
  return json(body);
};

/** POST { photoIds }: the PC moved these aside (or they were already gone). */
export const POST: APIRoute = async ({ request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;
  const body = await readJson(request, ConfirmRemovalsRequest);
  if (body instanceof Response) return body;
  return json({ confirmed: await confirmRemovals(db, body.photoIds) });
};
