import { describe, expect, it } from "vitest";
import { countedAs } from "./demo-limits.ts";

describe("countedAs", () => {
  it("counts new guests, comments and albums", () => {
    expect(countedAs("POST", "/api/auth/sign-in/anonymous")).toBe("guests");
    expect(countedAs("POST", "/api/photos/abcdefghijklmnop/comments")).toBe(
      "comments",
    );
    expect(countedAs("POST", "/api/albums")).toBe("albums");
  });

  it("leaves everything else alone", () => {
    expect(countedAs("GET", "/api/albums")).toBeNull();
    expect(
      countedAs("GET", "/api/photos/abcdefghijklmnop/comments"),
    ).toBeNull();
    expect(countedAs("POST", "/api/albums/abcdefghijklmnop/photos")).toBeNull();
    expect(countedAs("DELETE", "/api/comments/abcdefghijklmnop")).toBeNull();
  });
});
