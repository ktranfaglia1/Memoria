import { describe, expect, it } from "vitest";
import { whenWritten } from "./when.ts";

describe("whenWritten", () => {
  const now = new Date(2026, 11, 5, 15, 0).getTime();
  const minutes = (n: number) => now - n * 60_000;

  it("says just now, minutes and hours for today", () => {
    expect(whenWritten(now - 10_000, now)).toBe("Just now");
    expect(whenWritten(minutes(12), now)).toBe("12 min ago");
    expect(whenWritten(minutes(180), now)).toBe("3 hr ago");
  });

  it("says yesterday, then a date", () => {
    expect(whenWritten(new Date(2026, 11, 4, 9).getTime(), now)).toBe(
      "Yesterday",
    );
    expect(whenWritten(new Date(2026, 2, 3, 9).getTime(), now)).toBe("Mar 3");
    expect(whenWritten(new Date(2021, 2, 3, 9).getTime(), now)).toBe(
      "Mar 3, 2021",
    );
  });
});
