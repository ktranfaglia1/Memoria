/**
 * Reads a JPEG's header segments: its size, and whether it carries metadata
 * that can say where or by whom it was taken (EXIF or XMP in APP1, IPTC in
 * APP13, a comment). Any such segment counts, whatever it holds: Safari's
 * canvas writes a harmless EXIF block, which the browser removes before
 * sending (lib/client/jpeg.ts).
 */
export interface JpegInfo {
  width: number;
  height: number;
  /** EXIF, XMP, IPTC or a comment: anything that might name a place or person. */
  hasMetadata: boolean;
}

const APP1 = 0xe1;
const APP13 = 0xed;
const COMMENT = 0xfe;
const START_OF_SCAN = 0xda;
// Start-of-frame markers (C0–CF) except DHT (C4), JPG (C8) and DAC (CC).
const isFrame = (m: number) =>
  m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

/** Null if this isn't a JPEG with a readable size. */
export function readJpeg(bytes: Uint8Array): JpegInfo | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let width = 0;
  let height = 0;
  let hasMetadata = false;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    // Fill bytes before a marker.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Markers without a length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2 || at + 2 + length > bytes.length) return null;
    if (marker === APP1 || marker === APP13 || marker === COMMENT)
      hasMetadata = true;
    if (isFrame(marker) && length >= 7) {
      height = (bytes[at + 5]! << 8) | bytes[at + 6]!;
      width = (bytes[at + 7]! << 8) | bytes[at + 8]!;
    }
    if (marker === START_OF_SCAN) break;
    at += 2 + length;
  }
  if (!width || !height) return null;
  return { width, height, hasMetadata };
}
