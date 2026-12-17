import { describe, expect, it } from "vitest";
import { summaryLine } from "./summary.ts";

describe("summaryLine", () => {
  it("says what was searched for", () => {
    expect(
      summaryLine(
        { count: 3, videos: 1, since: 2026 },
        { search: "beach" },
        2026,
      ),
    ).toBe("2 photos and 1 video matching “beach”");
  });

  const year = 2026;
  it("describes the whole library", () => {
    expect(summaryLine({ count: 61, videos: 2, since: 2017 }, {}, year)).toBe(
      "59 photos and 2 videos, going back to 2017",
    );
    expect(summaryLine({ count: 1, videos: 0, since: 2026 }, {}, year)).toBe(
      "1 photo",
    );
    expect(summaryLine({ count: 2, videos: 2, since: null }, {}, year)).toBe(
      "2 videos",
    );
  });

  it("follows the filter", () => {
    expect(
      summaryLine(
        { count: 3, videos: 1, since: 2019 },
        { favorites: true },
        year,
      ),
    ).toBe("3 favorites, going back to 2019");
    expect(
      summaryLine(
        { count: 12, videos: 0, since: 2026 },
        { byName: "Mom" },
        year,
      ),
    ).toBe("12 photos added by Mom");
  });

  it("says nothing when there's nothing", () => {
    expect(summaryLine({ count: 0, videos: 0, since: null }, {}, year)).toBe(
      null,
    );
  });
});
