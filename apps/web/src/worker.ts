/**
 * The Worker entry: Astro handles every request. The cron triggers
 * (wrangler.jsonc "triggers", Sundays) empty expired photos from Recently
 * deleted and send the Sunday backup reminder.
 */
import { handle } from "@astrojs/cloudflare/handler";
import { EmailMessage } from "cloudflare:email";
import { db } from "./lib/server/db.ts";
import { isReminderTime, sendReminder } from "./lib/server/reminder.ts";
import { purgeExpired } from "./lib/server/trash.ts";

export default {
  fetch: handle,
  async scheduled(controller, env, ctx) {
    // Both Sunday triggers run this; the second finds nothing left to do.
    ctx.waitUntil(
      purgeExpired(db, env.BUCKET, controller.scheduledTime).then((n) =>
        console.log(`trash: ${n} removed for good`),
      ),
    );
    if (!isReminderTime(new Date(controller.scheduledTime))) return;
    ctx.waitUntil(
      sendReminder(db, (from, to, raw) =>
        env.EMAIL.send(new EmailMessage(from, to, raw)),
      ).then((sent) => console.log(`backup reminder: ${sent} sent`)),
    );
  },
} satisfies ExportedHandler<Env>;
