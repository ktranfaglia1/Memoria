/**
 * The Worker entry: Astro handles every request. The cron triggers
 * (wrangler.jsonc "triggers") tidy up daily (originals brought back from the
 * home PC a day ago, photos 30 days in Recently deleted) and send the Sunday
 * backup reminder. HomePc is the Durable Object for the PC's live connection.
 * The demo deployment's nightly trigger only undoes what visitors did.
 */
import { handle } from "@astrojs/cloudflare/handler";
import { EmailMessage } from "cloudflare:email";
import { db } from "./lib/server/db.ts";
import { isDemo, resetDemo } from "./lib/server/demo.ts";
import { isReminderTime, sendReminder } from "./lib/server/reminder.ts";
import { expireRestored } from "./lib/server/restores.ts";
import { purgeExpired } from "./lib/server/trash.ts";

export { HomePc } from "./lib/server/home-pc.ts";

export default {
  fetch: handle,
  async scheduled(controller, env, ctx) {
    if (isDemo) {
      ctx.waitUntil(resetDemo(db).then(() => console.log("demo: reset")));
      return;
    }
    // Every trigger runs these; a repeat finds nothing left to do.
    ctx.waitUntil(
      purgeExpired(db, env.BUCKET, controller.scheduledTime).then((n) =>
        console.log(`trash: ${n} removed for good`),
      ),
    );
    ctx.waitUntil(
      expireRestored(db, env.BUCKET, controller.scheduledTime).then((n) =>
        console.log(`restored originals: ${n} removed from the cloud`),
      ),
    );
    const email = env.EMAIL;
    if (!email || !isReminderTime(new Date(controller.scheduledTime))) return;
    ctx.waitUntil(
      sendReminder(db, (from, to, raw) =>
        email.send(new EmailMessage(from, to, raw)),
      ).then((sent) => console.log(`backup reminder: ${sent} sent`)),
    );
  },
} satisfies ExportedHandler<Env>;
