import { describe, expect, it } from "vitest";
import { canDelete } from "./comments.ts";

describe("canDelete", () => {
  it("lets authors delete their own comments", () => {
    expect(canDelete("u1", { id: "u1", isAdmin: false })).toBe(true);
  });
  it("lets admins delete anyone's", () => {
    expect(canDelete("u1", { id: "u2", isAdmin: true })).toBe(true);
  });
  it("stops everyone else", () => {
    expect(canDelete("u1", { id: "u2", isAdmin: false })).toBe(false);
  });
});
