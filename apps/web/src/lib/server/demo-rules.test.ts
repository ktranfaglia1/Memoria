import { describe, expect, it } from "vitest";
import { demoRule } from "./demo-rules.ts";

const id = "abcdefghijklmnop";

describe("demo rules", () => {
  it("removes everything that needs the home PC, uploads or an admin", () => {
    for (const path of [
      "/admin/import",
      "/admin/demo",
      "/api/agent/live",
      "/api/agent/queue",
      "/api/pc",
      "/api/pc/sync",
      "/api/uploads",
      `/api/uploads/${id}/complete`,
      "/api/admin/imports",
    ]) {
      expect(demoRule("GET", path), path).toBe("gone");
      expect(demoRule("POST", path), path).toBe("gone");
    }
  });

  it("lets visitors look at everything else", () => {
    for (const path of [
      "/",
      "/albums",
      `/albums/${id}`,
      "/trash",
      "/slideshow",
      `/api/photos/${id}/original`,
      // Shown with made-up data, or stopping before anything is sent.
      "/admin",
      "/upload",
    ]) {
      expect(demoRule("GET", path), path).toBe("ok");
    }
  });

  it("blocks the admin page's own forms", () => {
    expect(demoRule("POST", "/admin")).toBe("blocked");
    expect(demoRule("POST", "/upload")).toBe("blocked");
  });

  it("allows only the changes a guest can try", () => {
    expect(demoRule("POST", "/api/auth/sign-in/anonymous")).toBe("ok");
    expect(demoRule("POST", "/api/auth/sign-out")).toBe("ok");
    expect(demoRule("PUT", `/api/photos/${id}/favorite`)).toBe("ok");
    expect(demoRule("DELETE", `/api/photos/${id}/favorite`)).toBe("ok");
    expect(demoRule("POST", `/api/photos/${id}/comments`)).toBe("ok");
    expect(demoRule("DELETE", `/api/comments/${id}`)).toBe("ok");
    expect(demoRule("POST", "/api/photos/trash")).toBe("ok");
    expect(demoRule("POST", "/api/photos/favorites")).toBe("ok");
    expect(demoRule("POST", "/api/albums")).toBe("ok");
    expect(demoRule("PATCH", `/api/albums/${id}`)).toBe("ok");
    expect(demoRule("POST", `/api/albums/${id}/photos`)).toBe("ok");
  });

  it("blocks every other change", () => {
    expect(demoRule("POST", "/api/auth/update-user")).toBe("blocked");
    // A guest's light or dark choice stays on their device.
    expect(demoRule("PUT", "/api/me/theme")).toBe("blocked");
    expect(demoRule("POST", "/api/auth/sign-in/social")).toBe("blocked");
    expect(demoRule("POST", `/api/photos/${id}/rotation`)).toBe("blocked");
    expect(demoRule("PUT", `/api/photos/${id}/thumb`)).toBe("blocked");
    expect(demoRule("PUT", `/api/photos/${id}/preview`)).toBe("blocked");
    expect(demoRule("POST", `/api/photos/${id}/restore`)).toBe("blocked");
    expect(demoRule("POST", "/api/slideshow")).toBe("blocked");
    expect(demoRule("POST", "/")).toBe("blocked");
    // Near misses of allowed paths.
    expect(demoRule("PUT", `/api/photos/${id}/favorite/x`)).toBe("blocked");
    expect(demoRule("POST", "/api/albums/../admin")).toBe("blocked");
  });
});
