import { describe, expect, it } from "vitest";
import { TRASH_DAYS } from "@memoria/shared";
import { objectKeys, purgeTime } from "./trash.ts";

describe("trash", () => {
  it("removes a photo for good TRASH_DAYS after it was deleted", () => {
    const deletedAt = Date.UTC(2026, 11, 1);
    expect(purgeTime(deletedAt)).toBe(
      deletedAt + TRASH_DAYS * 24 * 60 * 60 * 1000,
    );
  });

  it("knows every cloud object a photo can have", () => {
    expect(objectKeys("abcdefghijklmnop")).toEqual([
      "inbox/abcdefghijklmnop",
      "thumbs/abcdefghijklmnop.jpg",
      "previews/abcdefghijklmnop.jpg",
    ]);
  });
});
