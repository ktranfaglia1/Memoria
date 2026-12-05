import { describe, expect, it } from "vitest";
import {
  buildMime,
  buildReminder,
  isReminderTime,
  type ReminderStats,
} from "./reminder.ts";

const base: ReminderStats = {
  awaitingBackup: 12,
  waitingForPc: 0,
  lastBackupAt: Date.UTC(2026, 10, 22, 23),
  uploadFailures7d: 0,
  failedSyncRuns7d: 0,
};
const now = Date.UTC(2026, 10, 29, 23);

describe("buildReminder", () => {
  it("says how many photos to back up and when the last backup was", () => {
    const message = buildReminder(base, { now })!;
    expect(message.subject).toBe("Memoria: 12 photos to back up");
    expect(message.text).toContain(
      "12 photos on the home drive aren't backed up yet.",
    );
    expect(message.text).toContain("Last backup: Nov 22, 2026 (7 days ago)");
    expect(message.text).not.toContain("Problems");
  });

  it("sends nothing when everything is backed up, unless forced", () => {
    expect(buildReminder({ ...base, awaitingBackup: 0 }, { now })).toBeNull();
    expect(
      buildReminder({ ...base, awaitingBackup: 0 }, { now, force: true })
        ?.subject,
    ).toBe("Memoria: test email");
  });

  it("mentions problems and photos waiting for the PC", () => {
    const text = buildReminder(
      {
        ...base,
        awaitingBackup: 1,
        waitingForPc: 3,
        uploadFailures7d: 2,
        failedSyncRuns7d: 1,
        lastBackupAt: null,
      },
      { now },
    )!.text;
    expect(text).toContain("1 photo on the home drive isn't backed up yet.");
    expect(text).toContain("Last backup: never");
    expect(text).toContain("Waiting for the PC to sync: 3 photos.");
    expect(text).toContain("2 failed uploads, 1 sync run with errors");
  });
});

describe("buildMime", () => {
  it("builds a plain-text message with a base64 body", () => {
    const raw = buildMime({
      from: "memoria@example.com",
      to: "someone@example.com",
      subject: "Hi\nthere",
      text: "Line one\nLíne two",
      date: new Date(Date.UTC(2026, 10, 29, 23)),
      messageId: "id@example.com",
    });
    const [headers, body] = raw.split("\r\n\r\n");
    expect(headers).toContain("From: Memoria <memoria@example.com>");
    expect(headers).toContain("Subject: Hi there");
    expect(headers).toContain("Date: Sun, 29 Nov 2026 23:00:00 GMT");
    expect(headers).toContain("Content-Transfer-Encoding: base64");
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(body!.replace(/\s/g, "")), (c) => c.charCodeAt(0)),
    );
    expect(decoded).toBe("Line one\r\nLíne two");
  });
});

describe("isReminderTime", () => {
  it("matches Sunday 6 pm in New York in winter and summer", () => {
    expect(isReminderTime(new Date(Date.UTC(2026, 11, 6, 23)))).toBe(true); // EST
    expect(isReminderTime(new Date(Date.UTC(2026, 11, 6, 22)))).toBe(false);
    expect(isReminderTime(new Date(Date.UTC(2026, 6, 5, 22)))).toBe(true); // EDT
    expect(isReminderTime(new Date(Date.UTC(2026, 6, 5, 23)))).toBe(false);
    expect(isReminderTime(new Date(Date.UTC(2026, 11, 7, 23)))).toBe(false); // Monday
  });
});
