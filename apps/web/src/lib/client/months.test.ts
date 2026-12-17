import type { GalleryPhoto } from "@memoria/shared";
import { describe, expect, it } from "vitest";
import { byMonth, monthHeight, tileLayout } from "./months.ts";

const photo = (id: string, date: Date) =>
  ({ id, date: date.getTime() }) as GalleryPhoto;

describe("byMonth", () => {
  it("starts a group at each new month, keeping the order", () => {
    const groups = byMonth([
      photo("a", new Date(2026, 11, 20)),
      photo("b", new Date(2026, 11, 1)),
      photo("c", new Date(2026, 10, 30)),
      photo("d", new Date(2025, 10, 30)),
    ]);
    expect(
      groups.map((g) => `${g.month} ${g.year}: ${g.photos.map((p) => p.id)}`),
    ).toEqual(["December 2026: a,b", "November 2026: c", "November 2025: d"]);
  });
});

describe("monthHeight", () => {
  it("counts whole rows, with a gap between each", () => {
    const layout = tileLayout("120.5px 120.5px 120.5px")!;
    expect(layout).toEqual({ columns: 3, size: 120.5 });
    expect(monthHeight(3, layout)).toBe("calc(3rem + 120.50px)");
    expect(monthHeight(7, layout)).toBe("calc(3.5rem + 361.50px)");
  });

  it("has no layout for a grid that isn't laid out", () => {
    expect(tileLayout("none")).toBeNull();
    expect(tileLayout("")).toBeNull();
  });
});
