import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import type { SyncNowResponse } from "@memoria/shared";
import { z } from "zod";
import { homePc } from "../../../lib/server/home-pc.ts";
import { json, readJson } from "../../../lib/server/http.ts";

/** POST {}: asks the home PC to save waiting photos now. */
export const POST: APIRoute = async ({ request }) => {
  // A JSON body: a form on another site can't send this.
  const body = await readJson(request, z.object({}));
  if (body instanceof Response) return body;
  const result: SyncNowResponse = {
    sent: await homePc(env.HOME_PC).syncNow(),
  };
  return json(result);
};
