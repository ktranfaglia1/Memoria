/**
 * The Worker entry: Astro handles every request, and the cron trigger
 * (wrangler.jsonc "triggers") sends the Sunday backup reminder.
 */
import { handle } from "@astrojs/cloudflare/handler";
import { EmailMessage } from "cloudflare:email";
import { db } from "./lib/server/db.ts";
import { isReminderTime, sendReminder } from "./lib/server/reminder.ts";

export default {
  fetch: handle,
  async scheduled(controller, env, ctx) {
    if (!isReminderTime(new Date(controller.scheduledTime))) return;
    ctx.waitUntil(
      sendReminder(db, (from, to, raw) =>
        env.EMAIL.send(new EmailMessage(from, to, raw)),
      ).then((sent) => console.log(`backup reminder: ${sent} sent`)),
    );
  },
} satisfies ExportedHandler<Env>;
