import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { requireAgent } from "../../../lib/server/agent-auth.ts";
import { homePc } from "../../../lib/server/home-pc.ts";

/** GET (WebSocket upgrade): the home PC's live connection (see home-pc.ts). */
export const GET: APIRoute = async ({ request }) => {
  const agent = await requireAgent(request);
  if (agent instanceof Response) return agent;
  return homePc(env.HOME_PC).fetch(request);
};
