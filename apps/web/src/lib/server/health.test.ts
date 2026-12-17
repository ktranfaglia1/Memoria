import { describe, expect, it } from "vitest";
import {
  agentState,
  databaseCopyTone,
  explainFailure,
  foldQuietRuns,
  healthCards,
  type HealthInput,
} from "./health.ts";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 11, 18);
const ago = (time: number) => `${Math.round((now - time) / DAY)}d ago`;

const healthy: HealthInput = {
  pc: { online: true, since: now - DAY },
  lastBackup: { finishedAt: now - 2 * DAY, error: null, photoCount: 10 },
  lastVerify: { finishedAt: now - 10 * DAY, error: null, photoCount: 20 },
  awaitingBackup: 3,
  inboxBytes: 1,
  inboxCapBytes: 100,
  lastRun: { error: null, failed: 0 },
  problemCounts: { upload_recovered: 4, upload_stalled: 1 },
  stuckUploads: 0,
};
const card = (input: Partial<HealthInput>, key: string) =>
  healthCards({ ...healthy, ...input }, ago, now).find((c) => c.key === key)!;

describe("healthCards", () => {
  it("is all fine for a healthy library", () => {
    const cards = healthCards(healthy, ago, now);
    expect(cards.map((c) => c.tone)).toEqual(["ok", "ok", "ok", "ok", "ok"]);
    expect(card({}, "pc").value).toBe("On");
    expect(card({}, "backup")).toMatchObject({
      value: "2d ago",
      detail: "3 photos waiting",
    });
    expect(card({}, "verify").detail).toBe("20 photos matched");
    // Recovered and stalled uploads fixed themselves.
    expect(card({}, "problems").value).toBe("None");
  });

  it("flags a PC unseen for days, or never set up", () => {
    expect(card({ pc: { online: false, since: now - DAY } }, "pc").tone).toBe(
      "neutral",
    );
    expect(
      card({ pc: { online: false, since: now - 4 * DAY } }, "pc"),
    ).toMatchObject({
      tone: "warn",
      detail: "Last on 4d ago",
    });
    expect(card({ pc: { online: false, since: null } }, "pc").tone).toBe(
      "warn",
    );
  });

  it("says so when the PC's status couldn't be read", () => {
    expect(card({ pc: null }, "pc")).toMatchObject({
      tone: "neutral",
      value: "Unknown",
    });
  });

  it("asks for a backup when photos have waited too long, or one failed", () => {
    const old = { finishedAt: now - 20 * DAY, error: null, photoCount: 1 };
    expect(card({ lastBackup: old }, "backup").tone).toBe("warn");
    expect(card({ lastBackup: old, awaitingBackup: 0 }, "backup").tone).toBe(
      "ok",
    );
    expect(card({ lastBackup: null }, "backup").value).toBe("Never");
    expect(
      card({ lastBackup: { ...old, error: "drive missing" } }, "backup").tone,
    ).toBe("danger");
  });

  it("asks for a test restore when there's never been one, or it's old", () => {
    expect(card({ lastVerify: null }, "verify")).toMatchObject({
      tone: "warn",
      value: "Never",
    });
    const old = { finishedAt: now - 100 * DAY, error: null, photoCount: 5 };
    expect(card({ lastVerify: old }, "verify").tone).toBe("warn");
  });

  it("colours the inbox by how full it is", () => {
    expect(card({ inboxBytes: 1, inboxCapBytes: 1000 }, "inbox").value).toBe(
      "<1% full",
    );
    expect(card({ inboxBytes: 75 }, "inbox").tone).toBe("warn");
    expect(card({ inboxBytes: 95 }, "inbox").tone).toBe("danger");
  });

  it("counts what needs a look, and points to it", () => {
    expect(
      card(
        { problemCounts: { upload_failed: 2 }, stuckUploads: 1 },
        "problems",
      ),
    ).toMatchObject({
      tone: "warn",
      value: "2 to look at",
      detail: "2 upload problems · 1 stuck upload",
      href: "#problems",
    });
    expect(card({ lastRun: { error: null, failed: 2 } }, "problems").href).toBe(
      "#pc",
    );
    expect(
      card({ lastRun: { error: "boom", failed: 0 } }, "problems").tone,
    ).toBe("danger");
  });
});

describe("databaseCopyTone", () => {
  it("wants a copy about every week", () => {
    expect(databaseCopyTone(now - 8 * DAY, now)).toBe("ok");
    expect(databaseCopyTone(now - 16 * DAY, now)).toBe("warn");
    expect(databaseCopyTone(null, now)).toBe("warn");
  });
});

describe("agentState", () => {
  it("tells active, stale, revoked and never-used tokens apart", () => {
    expect(agentState({ lastSeenAt: now - DAY, revokedAt: null }, now)).toBe(
      "active",
    );
    expect(
      agentState({ lastSeenAt: now - 5 * DAY, revokedAt: null }, now),
    ).toBe("stale");
    expect(agentState({ lastSeenAt: now, revokedAt: now }, now)).toBe(
      "revoked",
    );
    expect(agentState({ lastSeenAt: null, revokedAt: null }, now)).toBe(
      "never",
    );
  });
});

describe("foldQuietRuns", () => {
  const run = (
    finishedAt: number,
    saved = 0,
    failed = 0,
    error: string | null = null,
  ) => ({
    finishedAt,
    saved,
    failed,
    error,
  });

  it("folds runs that did nothing into one line between busy ones", () => {
    const items = foldQuietRuns([
      run(9, 5),
      run(8),
      run(7),
      run(6),
      run(5, 0, 2),
      run(4),
    ]);
    expect(
      items.map((i) => (i.kind === "run" ? i.run.finishedAt : `${i.count}q`)),
    ).toEqual([9, "3q", 5, "1q"]);
    const quiet = items[1];
    expect(quiet.kind === "quiet" && [quiet.first, quiet.last]).toEqual([6, 8]);
  });

  it("keeps a run with an error even if it saved nothing", () => {
    expect(foldQuietRuns([run(1, 0, 0, "offline")])[0].kind).toBe("run");
  });
});

describe("explainFailure", () => {
  it("puts the agent's errors in plain words", () => {
    expect(
      explainFailure(
        "GET /api/agent/photos/abc/original: 404 Original not in the cloud inbox.",
      ),
    ).toMatch(/no longer in the cloud/);
    expect(
      explainFailure(
        "POST /api/agent/photos/abc/archived: 400 Invalid request.",
      ),
    ).toBe("Memoria turned down the PC's request.");
    expect(explainFailure("GET /api/agent/queue: 401 Unauthorized")).toMatch(
      /key/,
    );
    expect(
      explainFailure("GET /api/agent/queue: 503 Service Unavailable"),
    ).toMatch(/server error/);
    expect(explainFailure("ENOSPC: no space left on device, write")).toBe(
      "The PC's drive is full.",
    );
    expect(explainFailure("fetch failed")).toMatch(/couldn't reach/);
    expect(
      explainFailure(
        "Photos/2024/x.jpg already exists with different contents; not overwriting",
      ),
    ).toMatch(/nothing was overwritten/);
    expect(explainFailure("weird")).toBe("Something went wrong on the PC.");
  });
});
