import type { GalleryPhoto } from "@memoria/shared";

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long" });

export interface MonthGroup {
  key: string;
  month: string;
  year: number;
  photos: GalleryPhoto[];
}

/** Photos grouped under month headings, in the order given (newest first). */
export function byMonth(photos: GalleryPhoto[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const photo of photos) {
    const date = new Date(photo.date);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const group = groups.at(-1);
    if (group?.key === key) group.photos.push(photo);
    else {
      groups.push({
        key,
        month: monthFormat.format(date),
        year: date.getFullYear(),
        photos: [photo],
      });
    }
  }
  return groups;
}

/** The grid's shape at the page's current width. */
export interface TileLayout {
  columns: number;
  /** A tile's side, in pixels. */
  size: number;
}

/** Reads a CSS grid's shape from its computed `grid-template-columns`. */
export function tileLayout(templateColumns: string): TileLayout | null {
  const tracks = templateColumns.split(" ").map(parseFloat);
  const size = tracks[0];
  return size && tracks.every((t) => t > 0)
    ? { columns: tracks.length, size }
    : null;
}

/**
 * How tall a month is (heading, rows of square tiles, gaps between them), for
 * the browser to leave the room without drawing it. Must match Month's classes.
 */
export function monthHeight(photos: number, layout: TileLayout): string {
  const rows = Math.ceil(photos / layout.columns);
  return `calc(${3 + (rows - 1) * 0.25}rem + ${(rows * layout.size).toFixed(2)}px)`;
}
