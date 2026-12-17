import { describe, expect, it } from "vitest";
import { fileNameFrom, leftOut } from "./save-many.ts";

describe("fileNameFrom", () => {
  it("reads the name the server sends", () => {
    expect(
      fileNameFrom("inline; filename*=UTF-8''Nana%27s%20caf%C3%A9.jpg"),
    ).toBe("Nana's café.jpg");
    expect(fileNameFrom(null)).toBeNull();
    expect(fileNameFrom("inline; filename*=UTF-8''%E0%A4%A")).toBeNull();
  });
});

describe("leftOut", () => {
  it("says what's missing, if anything is", () => {
    expect(leftOut({ pcOff: 0, tooMany: 0, failed: 0 })).toBeNull();
    expect(leftOut({ pcOff: 2, tooMany: 0, failed: 1 })).toBe(
      "Left out: 2 only on the home PC, which is off or asleep; 1 that couldn't be fetched.",
    );
  });
});
