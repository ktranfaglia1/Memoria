/**
 * Reads when a video was recorded from its QuickTime/MP4 header (the
 * creation time in moov/mvhd, stored in UTC as seconds since 1904). Works on
 * any byte source through `readAt`, so it serves both the browser (File
 * slices) and the PC agent (file handles) without loading the whole video.
 */

/** Reads `length` bytes at `offset` (fewer at the end of the file). */
export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>;

/** Seconds from 1904-01-01 to 1970-01-01, both UTC. */
const MAC_EPOCH_OFFSET = 2_082_844_800;

/** Boxes inspected before giving up, so a broken file can't loop forever. */
const MAX_BOXES = 10_000;

interface Box {
  type: string;
  /** Where the box's contents start, and end (exclusive). */
  start: number;
  end: number;
}

async function readBox(
  readAt: ReadAt,
  offset: number,
  limit: number,
): Promise<Box | null> {
  if (offset + 8 > limit) return null;
  const header = await readAt(offset, 16);
  if (header.length < 8) return null;
  const view = new DataView(header.buffer, header.byteOffset, header.length);
  const type = String.fromCharCode(...header.subarray(4, 8));
  let size = view.getUint32(0);
  let headerSize = 8;
  if (size === 1) {
    if (header.length < 16) return null;
    size = Number(view.getBigUint64(8));
    headerSize = 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  if (size < headerSize || offset + size > limit) return null;
  return { type, start: offset + headerSize, end: offset + size };
}

async function findBox(
  readAt: ReadAt,
  type: string,
  start: number,
  end: number,
): Promise<Box | null> {
  let offset = start;
  for (let i = 0; i < MAX_BOXES; i++) {
    const box = await readBox(readAt, offset, end);
    if (!box) return null;
    if (box.type === type) return box;
    offset = box.end;
  }
  return null;
}

/** Recording time (ms since epoch), or null if the file doesn't say. */
export async function readVideoCreatedAt(
  readAt: ReadAt,
  size: number,
): Promise<number | null> {
  try {
    const moov = await findBox(readAt, "moov", 0, size);
    if (!moov) return null;
    const mvhd = await findBox(readAt, "mvhd", moov.start, moov.end);
    if (!mvhd) return null;
    const data = await readAt(mvhd.start, 12);
    if (data.length < 8) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.length);
    const version = data[0];
    const seconds =
      version === 1
        ? data.length >= 12
          ? Number(view.getBigUint64(4))
          : 0
        : view.getUint32(4);
    if (seconds === 0) return null;
    const ms = (seconds - MAC_EPOCH_OFFSET) * 1000;
    // Ignore obviously unset or corrupt dates.
    const year = new Date(ms).getUTCFullYear();
    return year >= 1990 && year <= 2100 ? ms : null;
  } catch {
    return null;
  }
}
