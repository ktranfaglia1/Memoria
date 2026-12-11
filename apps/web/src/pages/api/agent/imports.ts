import type { APIRoute } from "astro";
import type { AgentImportsResponse } from "@memoria/shared";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import { db } from "../../../lib/server/db.ts";
import { json } from "../../../lib/server/http.ts";
import { importQueue } from "../../../lib/server/imports.ts";

/** Imported photos for the home PC to copy from its import folder, oldest first. */
export const GET: APIRoute = async ({ request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;
  const body: AgentImportsResponse = { photos: await importQueue(db) };
  return json(body);
};
