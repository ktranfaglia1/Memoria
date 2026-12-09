/**
 * Parses a single-range HTTP Range header ("bytes=0-499", "bytes=500-",
 * "bytes=-500") for a resource of `size` bytes. Returns the inclusive byte
 * range, or null when it can't be satisfied (or asks for several ranges).
 */
export function parseRange(
  header: string,
  size: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || size <= 0) return null;
  const [, first, last] = match;
  if (first === "" && last === "") return null;
  if (first === "") {
    // The last N bytes.
    const n = Number(last);
    if (n === 0) return null;
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(first);
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (start >= size || end < start) return null;
  return { start, end };
}
