/**
 * The admin page's at-a-glance judgements: which things are fine, which
 * need a look, and plain words for the PC agent's error messages. Pure, so
 * the thresholds are tested.
 */

export type Tone = "ok" | "neutral" | "warn" | "danger";

const DAY = 24 * 60 * 60 * 1000;

/** A PC unseen this long is worth a look (it should wake at least weekly). */
export const PC_STALE_DAYS = 3;
/** Photos waiting this long for a backup: time to plug in the WD drive. */
export const BACKUP_DUE_DAYS = 14;
/** The PC copies the database weekly: this long without one needs a look. */
export const DATABASE_COPY_DUE_DAYS = 15;
/** A test restore should be repeated about every three months. */
export const VERIFY_DUE_DAYS = 90;

export interface Card {
  key: "pc" | "backup" | "verify" | "inbox" | "problems";
  label: string;
  tone: Tone;
  value: string;
  detail: string;
  /** Section of the page with the details. */
  href: string;
}

interface BackupRun {
  finishedAt: number;
  error: string | null;
  photoCount: number;
}

export interface HealthInput {
  /** Null when the PC's status couldn't be read just now. */
  pc: { online: boolean; since: number | null } | null;
  lastBackup: BackupRun | null;
  lastVerify: BackupRun | null;
  awaitingBackup: number;
  inboxBytes: number;
  inboxCapBytes: number;
  lastRun: { error: string | null; failed: number } | null;
  /** Upload problems in the last 30 days, by kind. */
  problemCounts: Record<string, number>;
  stuckUploads: number;
}

const days = (ms: number) => Math.floor(ms / DAY);
const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** Problems worth an admin's attention (recovered and stalled ones fixed themselves). */
export const SERIOUS_PROBLEMS = [
  "upload_failed",
  "slots_failed",
  "preview_failed",
];

export function healthCards(
  input: HealthInput,
  ago: (time: number) => string,
  now = Date.now(),
): Card[] {
  return [
    pcCard(input, ago, now),
    backupCard(input, ago, now),
    verifyCard(input, ago, now),
    inboxCard(input),
    problemsCard(input),
  ];
}

function pcCard(
  { pc }: HealthInput,
  ago: (t: number) => string,
  now: number,
): Card {
  const base = { key: "pc", label: "Home PC", href: "#pc" } as const;
  if (!pc) {
    return {
      ...base,
      tone: "neutral",
      value: "Unknown",
      detail: "Couldn't check just now",
    };
  }
  if (pc.online) {
    return {
      ...base,
      tone: "ok",
      value: "On",
      detail: pc.since ? `Connected ${ago(pc.since)}` : "Connected",
    };
  }
  if (pc.since === null) {
    return {
      ...base,
      tone: "warn",
      value: "Never connected",
      detail: "Set up the agent on the PC",
    };
  }
  const stale = now - pc.since > PC_STALE_DAYS * DAY;
  return {
    ...base,
    tone: stale ? "warn" : "neutral",
    value: "Asleep",
    detail: `Last on ${ago(pc.since)}`,
  };
}

function backupCard(
  { lastBackup, awaitingBackup }: HealthInput,
  ago: (t: number) => string,
  now: number,
): Card {
  const base = { key: "backup", label: "Backup", href: "#backups" } as const;
  const waiting =
    awaitingBackup > 0
      ? `${plural(awaitingBackup, "item")} waiting`
      : "Nothing waiting";
  if (!lastBackup) {
    return { ...base, tone: "warn", value: "Never", detail: waiting };
  }
  if (lastBackup.error) {
    return {
      ...base,
      tone: "danger",
      value: "Failed",
      detail: `Last try ${ago(lastBackup.finishedAt)}`,
    };
  }
  const overdue =
    awaitingBackup > 0 && now - lastBackup.finishedAt > BACKUP_DUE_DAYS * DAY;
  return {
    ...base,
    tone: overdue ? "warn" : "ok",
    value: ago(lastBackup.finishedAt).replace(/^./, (c) => c.toUpperCase()),
    detail: overdue ? `${waiting}: due for a backup` : waiting,
  };
}

function verifyCard(
  { lastVerify }: HealthInput,
  ago: (t: number) => string,
  now: number,
): Card {
  const base = {
    key: "verify",
    label: "Test restore",
    href: "#backups",
  } as const;
  if (!lastVerify) {
    return {
      ...base,
      tone: "warn",
      value: "Never",
      detail: "Run Test restore on the PC",
    };
  }
  if (lastVerify.error) {
    return {
      ...base,
      tone: "danger",
      value: "Failed",
      detail: `Last try ${ago(lastVerify.finishedAt)}`,
    };
  }
  const due = now - lastVerify.finishedAt > VERIFY_DUE_DAYS * DAY;
  return {
    ...base,
    tone: due ? "warn" : "ok",
    value: ago(lastVerify.finishedAt).replace(/^./, (c) => c.toUpperCase()),
    detail: due
      ? `${days(now - lastVerify.finishedAt)} days ago: time for another`
      : `${plural(lastVerify.photoCount, "photo")} matched`,
  };
}

function inboxCard({ inboxBytes, inboxCapBytes }: HealthInput): Card {
  const percent = inboxCapBytes > 0 ? (inboxBytes / inboxCapBytes) * 100 : 0;
  const shown = percent > 0 && percent < 1 ? "<1" : String(Math.round(percent));
  return {
    key: "inbox",
    label: "Cloud inbox",
    href: "#storage",
    tone: percent >= 90 ? "danger" : percent >= 70 ? "warn" : "ok",
    value: `${shown}% full`,
    detail: percent >= 70 ? "Back up soon to make room" : "Plenty of room",
  };
}

function problemsCard({
  lastRun,
  problemCounts,
  stuckUploads,
}: HealthInput): Card {
  const base = {
    key: "problems",
    label: "Problems",
    href: "#problems",
  } as const;
  if (lastRun?.error) {
    return {
      ...base,
      href: "#pc",
      tone: "danger",
      value: "Last sync failed",
      detail: "See Home PC",
    };
  }
  const uploads = SERIOUS_PROBLEMS.reduce(
    (n, kind) => n + (problemCounts[kind] ?? 0),
    0,
  );
  const parts = [
    lastRun && lastRun.failed > 0
      ? plural(lastRun.failed, "photo") + " not saved"
      : null,
    uploads > 0 ? plural(uploads, "upload problem") : null,
    stuckUploads > 0 ? plural(stuckUploads, "stuck upload") : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) {
    return { ...base, tone: "ok", value: "None", detail: "Last 30 days" };
  }
  return {
    ...base,
    href:
      lastRun && lastRun.failed > 0
        ? "#pc"
        : uploads > 0
          ? "#problems"
          : "#stuck",
    tone: "warn",
    value: parts.length === 1 ? "1 to look at" : `${parts.length} to look at`,
    detail: parts.join(" · "),
  };
}

/** The weekly copy of the database: fine, overdue, or never made. */
export const databaseCopyTone = (at: number | null, now = Date.now()): Tone =>
  at !== null && now - at <= DATABASE_COPY_DUE_DAYS * DAY ? "ok" : "warn";

export type AgentState = "active" | "stale" | "revoked" | "never";

/** Whether an agent token is in use: seen in the last few days. */
export function agentState(
  agent: { lastSeenAt: number | null; revokedAt: number | null },
  now = Date.now(),
): AgentState {
  if (agent.revokedAt !== null) return "revoked";
  if (agent.lastSeenAt === null) return "never";
  return now - agent.lastSeenAt > PC_STALE_DAYS * DAY ? "stale" : "active";
}

/** Sync runs, with stretches where nothing happened folded into one line. */
export type RunItem<R> =
  | { kind: "run"; run: R }
  | { kind: "quiet"; count: number; first: number; last: number };

export function foldQuietRuns<
  R extends {
    saved: number;
    failed: number;
    error: string | null;
    finishedAt: number;
  },
>(runs: R[]): RunItem<R>[] {
  const items: RunItem<R>[] = [];
  for (const run of runs) {
    const quiet = run.saved === 0 && run.failed === 0 && !run.error;
    const previous = items.at(-1);
    if (!quiet) {
      items.push({ kind: "run", run });
    } else if (previous?.kind === "quiet") {
      previous.count += 1;
      previous.first = Math.min(previous.first, run.finishedAt);
      previous.last = Math.max(previous.last, run.finishedAt);
    } else {
      items.push({
        kind: "quiet",
        count: 1,
        first: run.finishedAt,
        last: run.finishedAt,
      });
    }
  }
  return items;
}

/**
 * Plain words for an error the PC agent reported. The raw message stays
 * available under Details; this is the line an admin reads first.
 */
export function explainFailure(message: string): string {
  const m = message.toLowerCase();
  const status = /: (\d{3})\b/.exec(message)?.[1];
  if (m.includes("not in the cloud inbox")) {
    return "The original was no longer in the cloud; it may already be on the PC.";
  }
  if (
    m.includes("doesn't match its hash") ||
    m.includes("failed verification")
  ) {
    return "The copy didn't match the original, so it wasn't kept. The next sync tries again.";
  }
  if (m.includes("already exists with different contents")) {
    return "A different file already has this name on the PC, so nothing was overwritten.";
  }
  if (m.includes("enospc")) return "The PC's drive is full.";
  if (m.includes("eacces") || m.includes("eperm")) {
    return "The PC wasn't allowed to write to the library folder.";
  }
  if (m.includes("enoent"))
    return "A file or folder the PC needed wasn't there.";
  if (
    m.includes("fetch failed") ||
    m.includes("econnrefused") ||
    m.includes("econnreset") ||
    m.includes("etimedout") ||
    m.includes("enotfound")
  ) {
    return "The PC couldn't reach Memoria (network trouble).";
  }
  if (status === "401" || status === "403") {
    return "Memoria refused the PC's key; it may have been revoked.";
  }
  if (status === "404")
    return "Memoria didn't find that photo; it may have been deleted.";
  if (status?.startsWith("4")) return "Memoria turned down the PC's request.";
  if (status?.startsWith("5"))
    return "Memoria had a server error. The next sync tries again.";
  return "Something went wrong on the PC.";
}
