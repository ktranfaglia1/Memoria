import { readFile } from "node:fs/promises";
import exifr from "exifr";

/**
 * The photo's "date taken" from EXIF (ms since epoch), or null when it has none.
 *
 * Reads the file ourselves and hands exifr the bytes: exifr's own file reader
 * fails on Node 26 (it calls FileHandle.stat with an argument Node now rejects).
 */
export async function readTakenAt(path: string): Promise<number | null> {
  const tags = (await exifr.parse(await readFile(path), {
    pick: ["DateTimeOriginal", "CreateDate"],
  })) as { DateTimeOriginal?: unknown; CreateDate?: unknown } | undefined;
  const date = tags?.DateTimeOriginal ?? tags?.CreateDate;
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? date.getTime()
    : null;
}
