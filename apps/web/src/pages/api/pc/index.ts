import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import type { PcStatus } from "@memoria/shared";
import { db } from "../../../lib/server/db.ts";
import { homePc } from "../../../lib/server/home-pc.ts";
import { json } from "../../../lib/server/http.ts";
import { waitingCount } from "../../../lib/server/library.ts";

/** GET: whether the home PC is on (connected) and syncing. */
export const GET: APIRoute = async () => {
  const [connection, waiting] = await Promise.all([
    homePc(env.HOME_PC).status(),
    waitingCount(db),
  ]);
  return json({ ...connection, waiting } satisfies PcStatus);
};
