import { describe, expect, it } from "vitest";
import { describePc } from "./pc-status.ts";

const ago = (time: number) => `t${time}`;

describe("describePc", () => {
  it("offers Save now only when on, idle and something is waiting", () => {
    const on = { online: true, syncing: false, since: 5, waiting: 3 };
    expect(describePc(on, ago)).toMatchObject({
      tone: "ok",
      short: "PC on",
      since: "Connected t5",
      canSave: true,
    });
    expect(describePc({ ...on, waiting: 0 }, ago).canSave).toBe(false);
  });

  it("shows saving while a sync has photos to move", () => {
    const saving = { online: true, syncing: true, since: 5, waiting: 3 };
    expect(describePc(saving, ago)).toMatchObject({
      tone: "accent",
      short: "Saving",
      canSave: false,
    });
    // Nothing left to move: just on.
    expect(describePc({ ...saving, waiting: 0 }, ago).short).toBe("PC on");
  });

  it("says when an asleep PC was last on, if ever", () => {
    const asleep = { online: false, syncing: false, since: 9, waiting: 2 };
    expect(describePc(asleep, ago)).toMatchObject({
      tone: "neutral",
      short: "PC asleep",
      since: "Last on t9",
      canSave: false,
    });
    expect(describePc({ ...asleep, since: null }, ago).since).toBeNull();
  });
});
