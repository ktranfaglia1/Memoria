import { describe, expect, it } from "vitest";
import { readJpeg } from "../server/jpeg.ts";
import { stripJpegMetadata } from "./jpeg.ts";

/** A segment: marker, then its 2-byte length (counting itself) and body. */
const segment = (marker: number, body: number[]) => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 0xff,
  ...body,
];
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const jfif = segment(0xe0, [...text("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const exif = segment(0xe1, [...text("Exif\0\0MM"), 0, 42, 0, 0, 0, 8, 0, 0]);
const iptc = segment(0xed, text("Photoshop 3.0\0"));
const comment = segment(0xfe, text("hi"));
const profile = segment(0xe2, text("ICC_PROFILE\0"));
const frame = segment(0xc0, [8, 0, 20, 0, 30, 1, 1, 0x11, 0]);
// The picture data holds bytes that look like an EXIF marker.
const scan = [
  ...segment(0xda, [1, 1, 0, 0, 0x3f, 0]),
  ...[0x12, 0xff, 0xe1, 0, 4, 1, 2, 0xff, 0xd9],
];
const jpeg = (...parts: number[][]) =>
  new Uint8Array([0xff, 0xd8, ...parts.flat(), ...scan]);

describe("stripJpegMetadata", () => {
  it("removes the EXIF Safari adds, so the server accepts the photo", () => {
    const safari = jpeg(jfif, exif, profile, frame);
    expect(readJpeg(safari)?.hasMetadata).toBe(true);
    const stripped = stripJpegMetadata(safari);
    expect(stripped).toEqual(jpeg(jfif, profile, frame));
    expect(readJpeg(stripped)).toEqual({
      width: 30,
      height: 20,
      hasMetadata: false,
    });
  });

  it("removes every metadata segment, wherever it is in the header", () => {
    expect(
      stripJpegMetadata(jpeg(exif, jfif, exif, iptc, frame, comment)),
    ).toEqual(jpeg(jfif, frame));
  });

  it("leaves a JPEG without metadata as it is", () => {
    const plain = jpeg(jfif, profile, frame);
    expect(stripJpegMetadata(plain)).toEqual(plain);
  });

  it("leaves what isn't a whole JPEG for the server to refuse", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    expect(stripJpegMetadata(png)).toEqual(png);
    const cut = jpeg(jfif, exif).slice(0, 26);
    expect(stripJpegMetadata(cut)).toEqual(cut);
  });
});
