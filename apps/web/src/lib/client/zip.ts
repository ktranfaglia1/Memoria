/**
 * Puts files into one .zip, as they are (photos don't get smaller). Made in
 * the browser, so the server never has to hold them. The classic format:
 * fine up to 4 GB, far past what a download here holds (save-many.ts).
 */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32, a piece at a time: start at 0 and pass the last result back in. */
export function crc32(bytes: Uint8Array, from = 0): number {
  let c = ~from >>> 0;
  for (const byte of bytes) c = TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** "IMG_1.jpg", then "IMG_1 (2).jpg" for another of the same name. */
export function distinctNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const clean = name.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_") || "photo";
    const dot = clean.lastIndexOf(".");
    const [base, ext] =
      dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
    let free = clean;
    // Windows and Macs take A.JPG and a.jpg for the same file.
    for (let n = 2; taken.has(free.toLowerCase()); n++)
      free = `${base} (${n})${ext}`;
    taken.add(free.toLowerCase());
    return free;
  });
}

export async function zip(files: File[]): Promise<Blob> {
  const names = distinctNames(files.map((file) => file.name));
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let offset = 0;
  let indexSize = 0;
  for (const [i, file] of files.entries()) {
    let crc = 0;
    const reader = file.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      crc = crc32(value, crc);
    }
    const name = new TextEncoder().encode(names[i]);
    const { date, time } = dosTime(new Date(file.lastModified));
    // What both the file's own header and the index at the end say.
    const shared = [
      [2, 20], // Needs version 2.0
      [2, 0x0800], // Names are UTF-8
      [2, 0], // Stored, not compressed
      [2, time],
      [2, date],
      [4, crc],
      [4, file.size],
      [4, file.size],
      [2, name.length],
      [2, 0],
    ] as const;
    const header = fields([[4, 0x04034b50], ...shared]);
    parts.push(header, name, file);
    const entry = fields([
      [4, 0x02014b50],
      [2, 20],
      ...shared,
      [2, 0],
      [2, 0],
      [2, 0],
      [4, 0],
      [4, offset],
    ]);
    index.push(entry, name);
    offset += header.length + name.length + file.size;
    indexSize += entry.length + name.length;
  }
  const end = fields([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.length],
    [2, files.length],
    [4, indexSize],
    [4, offset],
    [2, 0],
  ]);
  return new Blob([...parts, ...index, end], { type: "application/zip" });
}

/** Numbers of 2 or 4 bytes, smallest byte first. */
function fields(list: readonly (readonly [2 | 4, number])[]) {
  const bytes = new Uint8Array(list.reduce((n, [size]) => n + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [size, value] of list) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return bytes;
}

/** Dates in a zip start in 1980 and count in two-second steps. */
function dosTime(d: Date): { date: number; time: number } {
  if (d.getFullYear() < 1980) return { date: (1 << 5) | 1, time: 0 };
  return {
    date:
      ((Math.min(d.getFullYear(), 2107) - 1980) << 9) |
      ((d.getMonth() + 1) << 5) |
      d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  };
}
