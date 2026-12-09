import { open, readFile } from "node:fs/promises";
import { isVideoType, readVideoCreatedAt } from "@memoria/shared";
import exifr from "exifr";

/**
 * When the photo was taken (EXIF) or the video recorded (its header), in ms
 * since epoch; null when the file doesn't say.
 *
 * Photos: reads the file ourselves and hands exifr the bytes (exifr's own
 * file reader fails on Node 26: it calls FileHandle.stat with an argument
 * Node now rejects). Videos: reads only the header boxes, never the whole
 * file.
 */
export async function readTakenAt(
  path: string,
  contentType = "",
): Promise<number | null> {
  if (isVideoType(contentType)) {
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      return await readVideoCreatedAt(async (offset, length) => {
        const buffer = new Uint8Array(length);
        const { bytesRead } = await file.read(buffer, 0, length, offset);
        return buffer.subarray(0, bytesRead);
      }, size);
    } finally {
      await file.close();
    }
  }
  const tags = (await exifr.parse(await readFile(path), {
    pick: ["DateTimeOriginal", "CreateDate"],
  })) as { DateTimeOriginal?: unknown; CreateDate?: unknown } | undefined;
  const date = tags?.DateTimeOriginal ?? tags?.CreateDate;
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? date.getTime()
    : null;
}
