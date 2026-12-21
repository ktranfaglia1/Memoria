import { describe, expect, it } from "vitest";
import { ago, whenWritten } from "./when.ts";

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

describe("ago", () => {
  const now = Date.UTC(2026, 11, 11, 18, 0);
  const minutes = (n: number) => now - n * 60_000;

  it("counts minutes, hours and days", () => {
    expect(ago(now - 5_000, now)).toBe("just now");
    expect(ago(now + 5_000, now)).toBe("just now");
    expect(ago(minutes(12), now)).toBe("12 min ago");
    expect(ago(minutes(59), now)).toBe("59 min ago");
    expect(ago(minutes(60), now)).toBe("1 hr ago");
    expect(ago(minutes(23 * 60 + 59), now)).toBe("23 hr ago");
    expect(ago(minutes(30 * 60), now)).toBe("1 day ago");
    expect(ago(minutes(4 * 24 * 60), now)).toBe("4 days ago");
  });

  it("gives a date after a week, with the year when it differs", () => {
    expect(ago(Date.UTC(2026, 10, 27, 17), now)).toBe("Nov 27");
    expect(ago(Date.UTC(2025, 10, 27, 17), now)).toBe("Nov 27, 2025");
  });
});
