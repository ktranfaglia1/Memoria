// Segments that hold metadata: EXIF and XMP (APP1), IPTC (APP13), comments.
// The server's check (lib/server/jpeg.ts) refuses a demo photo with any.
const METADATA = new Set([0xe1, 0xed, 0xfe]);
const START_OF_SCAN = 0xda;

/**
 * A copy of the JPEG without its metadata segments; the picture and its
 * colour profile are untouched. Safari writes a small EXIF block of its own
 * (size, colour space) into every JPEG a canvas makes. Only for JPEGs whose
 * pixels are already upright, as a canvas's are: an orientation tag goes too.
 * Bytes that don't read as a JPEG are returned from that point on as they are,
 * for the server to refuse.
 */
export function stripJpegMetadata(
  bytes: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer> {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const out = new Uint8Array(bytes.length);
  out.set(bytes.subarray(0, 2));
  let size = 2;
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    // Fill bytes before a marker.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === START_OF_SCAN) break;
    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (end < at + 4 || end > bytes.length) break;
    if (!METADATA.has(marker)) {
      out.set(bytes.subarray(at, end), size);
      size += end - at;
    }
    at = end;
  }
  // From here on it's the picture itself.
  out.set(bytes.subarray(at), size);
  return out.slice(0, size + bytes.length - at);
}
