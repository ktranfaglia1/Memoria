import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import {
  databasePage,
  databaseSchema,
} from "../../../lib/server/database-copy.ts";
import { json, jsonError } from "../../../lib/server/http.ts";

/**
 * For the home PC's weekly copy of the database: what it's made of, or with
 * ?table= (and ?after=) that table's rows, a page at a time.
 */
export const GET: APIRoute = async ({ request, url }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;

  const table = url.searchParams.get("table");
  if (table === null) return json(await databaseSchema(env.DB));
  const after = Number(url.searchParams.get("after") ?? "0");
  if (!Number.isSafeInteger(after)) return jsonError(400, "Invalid request.");
  const page = await databasePage(env.DB, table, after);
  return page ? json(page) : jsonError(404, "Not found.");
};
