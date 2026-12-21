import { and, count, eq, gt, isNull, max, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import {
  agentRuns,
  allowedEmails,
  appMeta,
  backups,
  clientEvents,
  photos,
} from "./schema.ts";

export const SENDER = "memoria@kyletranfaglia.top";
export const SITE = "https://memoria.kyletranfaglia.top";
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReminderStats {
  awaitingBackup: number;
  waitingForPc: number;
  lastBackupAt: number | null;
  uploadFailures7d: number;
  failedSyncRuns7d: number;
}

export async function reminderStats(
  db: Db,
  now = Date.now(),
): Promise<ReminderStats> {
  const since = now - 7 * DAY_MS;
  const [counts, lastBackup, failures, runs] = await Promise.all([
    db
      .select({
        awaitingBackup: sql<number>`count(*) filter (where ${photos.status} = 'on_drive' and ${photos.backedUpAt} is null)`,
        waitingForPc: sql<number>`count(*) filter (where ${photos.status} = 'in_cloud')`,
      })
      .from(photos)
      .get(),
    db
      .select({ at: max(backups.finishedAt) })
      .from(backups)
      .where(and(eq(backups.kind, "backup"), isNull(backups.error)))
      .get(),
    db
      .select({ n: count() })
      .from(clientEvents)
      .where(
        and(
          eq(clientEvents.kind, "upload_failed"),
          gt(clientEvents.receivedAt, since),
        ),
      )
      .get(),
    db
      .select({ n: count() })
      .from(agentRuns)
      .where(
        and(
          gt(agentRuns.receivedAt, since),
          sql`(${agentRuns.error} is not null or ${agentRuns.failed} > 0)`,
        ),
      )
      .get(),
  ]);
  return {
    awaitingBackup: counts?.awaitingBackup ?? 0,
    waitingForPc: counts?.waitingForPc ?? 0,
    lastBackupAt: lastBackup?.at ?? null,
    uploadFailures7d: failures?.n ?? 0,
    failedSyncRuns7d: runs?.n ?? 0,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The reminder's subject and text, or null when there is nothing to back up. */
export function buildReminder(
  stats: ReminderStats,
  { force = false, now = Date.now() } = {},
): { subject: string; text: string } | null {
  if (stats.awaitingBackup === 0 && !force) return null;
  const lines = [
    stats.awaitingBackup > 0
      ? `${plural(stats.awaitingBackup, "photo")} on the home PC ${stats.awaitingBackup === 1 ? "isn't" : "aren't"} backed up yet.`
      : "Everything on the home PC is backed up.",
    "",
    "To back up: on the home PC, plug in the backup drive and double-click Back up now.",
    "",
    `Last backup: ${
      stats.lastBackupAt
        ? `${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/New_York" }).format(stats.lastBackupAt)} (${Math.floor((now - stats.lastBackupAt) / DAY_MS)} days ago)`
        : "never"
    }`,
  ];
  if (stats.waitingForPc > 0) {
    lines.push(
      `Waiting for the home PC to save: ${plural(stats.waitingForPc, "photo")}.`,
    );
  }
  if (stats.uploadFailures7d > 0 || stats.failedSyncRuns7d > 0) {
    lines.push(
      `Problems this week: ${plural(stats.uploadFailures7d, "failed upload")}, ${plural(stats.failedSyncRuns7d, "sync run")} with errors. See the Admin page for details.`,
    );
  }
  lines.push(
    "",
    `${SITE}/admin`,
    "",
    "Sent by Memoria every Sunday when photos are waiting to be backed up.",
  );
  return {
    subject:
      stats.awaitingBackup > 0
        ? `Memoria: ${plural(stats.awaitingBackup, "photo")} to back up`
        : "Memoria: test email",
    text: lines.join("\n"),
  };
}

/** A plain-text email as raw MIME, for Cloudflare's send_email binding. */
export function buildMime({
  from,
  to,
  subject,
  text,
  date = new Date(),
  messageId = `${crypto.randomUUID()}@kyletranfaglia.top`,
}: {
  from: string;
  to: string;
  subject: string;
  text: string;
  date?: Date;
  messageId?: string;
}): string {
  // Base64 body: safe for any characters and line lengths.
  const bytes = new TextEncoder().encode(text.replace(/\r?\n/g, "\r\n"));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const body = btoa(binary).replace(/.{76}/g, "$&\r\n");
  return [
    `From: Memoria <${from}>`,
    `To: ${to}`,
    `Subject: ${subject.replace(/[\r\n]/g, " ")}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${messageId}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
    "",
  ].join("\r\n");
}

export async function adminEmails(db: Db): Promise<string[]> {
  const rows = await db
    .select({ email: allowedEmails.email })
    .from(allowedEmails)
    .where(eq(allowedEmails.role, "admin"))
    .all();
  return rows.map((row) => row.email);
}

/** Is it Sunday, 6 pm in New York? (The cron runs at 22:00 and 23:00 UTC to cover DST.) */
export function isReminderTime(at: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return get("weekday") === "Sun" && get("hour") === "18";
}

/**
 * Emails the admins when photos are waiting to be backed up (or always, with
 * `force`, for a test). Returns how many emails were sent.
 */
export async function sendReminder(
  db: Db,
  send: (from: string, to: string, raw: string) => Promise<unknown>,
  { force = false, now = Date.now() } = {},
): Promise<number> {
  const message = buildReminder(await reminderStats(db, now), { force, now });
  if (!message) return 0;
  let sent = 0;
  for (const to of await adminEmails(db)) {
    await send(SENDER, to, buildMime({ from: SENDER, to, ...message }));
    sent++;
  }
  if (!force) {
    await db
      .insert(appMeta)
      .values({ key: "reminder_last_sent", value: String(now) })
      .onConflictDoUpdate({ target: appMeta.key, set: { value: String(now) } });
  }
  return sent;
}
