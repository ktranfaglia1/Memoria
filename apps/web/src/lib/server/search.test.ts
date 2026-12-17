import { describe, expect, it } from "vitest";
import { parseSearch, searchTerms } from "./search.ts";

describe("parseSearch", () => {
  it("tidies what was typed", () => {
    expect(parseSearch("  Leo   beach ")).toBe("Leo beach");
    expect(parseSearch("   ")).toBeUndefined();
    expect(parseSearch(null)).toBeUndefined();
    expect(parseSearch("x".repeat(200))).toHaveLength(80);
  });
});

describe("searchTerms", () => {
  it("knows months, years and kinds, and keeps every word as text", () => {
    expect(searchTerms("Leo Dec 2024, videos")).toEqual([
      { text: "leo" },
      { text: "dec", month: 12 },
      { text: "2024", year: 2024 },
      { text: "videos", kind: "video" },
    ]);
    expect(searchTerms("sept")[0]!.month).toBe(9);
    expect(searchTerms("favourites")[0]!.favorite).toBe(true);
  });

  it("doesn't see months or years in other words", () => {
    expect(searchTerms("marcus ma 20245 img_2024")).toEqual([
      { text: "marcus" },
      { text: "ma" },
      { text: "20245" },
      { text: "img_2024" },
    ]);
  });

  it("stops at five words", () => {
    expect(searchTerms("a b c d e f g")).toHaveLength(5);
  });
});
