import { describe, expect, it } from "vitest";
import { SYNC_LATEST_MS, SYNC_QUIET_MS, syncAt } from "./sync-soon.ts";

const MIN = 60 * 1000;

describe("syncAt", () => {
  it("waits 15 minutes after one upload", () => {
    expect(syncAt(0, 0)).toBe(SYNC_QUIET_MS);
  });

  it("waits 15 minutes after the last upload of a batch", () => {
    // 2:00 to 2:40, every minute: one sync at 2:55.
    let at = 0;
    for (let t = 0; t <= 40 * MIN; t += MIN) at = syncAt(0, t);
    expect(at).toBe(55 * MIN);
  });

  it("asks two hours after the first upload if they never stop", () => {
    expect(syncAt(0, 110 * MIN)).toBe(SYNC_LATEST_MS);
    expect(syncAt(0, 3 * 60 * MIN)).toBe(SYNC_LATEST_MS);
  });
});
