import { describe, expect, it } from "vitest";
import { readJpeg } from "./jpeg.ts";

/** A segment: marker, then its 2-byte length (counting itself) and body. */
const segment = (marker: number, body: number[]) => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 0xff,
  ...body,
];
// Baseline frame: precision, height, width, one component.
const frame = (width: number, height: number) =>
  segment(0xc0, [
    8,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    1,
    1,
    0x11,
    0,
  ]);
const jfif = segment(
  0xe0,
  [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
);
const scan = [...segment(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0x34, 0xff, 0xd9];
const jpeg = (...parts: number[][]) =>
  new Uint8Array([0xff, 0xd8, ...parts.flat(), ...scan]);

describe("readJpeg", () => {
  it("reads the size of a plain JPEG, as a canvas writes it", () => {
    expect(readJpeg(jpeg(jfif, frame(2048, 1536)))).toEqual({
      width: 2048,
      height: 1536,
      hasMetadata: false,
    });
  });

  it("flags EXIF or XMP (APP1), IPTC (APP13) and comments", () => {
    const exif = segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0]);
    expect(readJpeg(jpeg(exif, frame(10, 10)))?.hasMetadata).toBe(true);
    expect(
      readJpeg(jpeg(segment(0xed, [1, 2]), frame(10, 10)))?.hasMetadata,
    ).toBe(true);
    expect(
      readJpeg(jpeg(segment(0xfe, [0x68, 0x69]), frame(10, 10)))?.hasMetadata,
    ).toBe(true);
  });

  it("allows a colour profile (APP2)", () => {
    expect(
      readJpeg(jpeg(jfif, segment(0xe2, [1, 2, 3]), frame(10, 10)))
        ?.hasMetadata,
    ).toBe(false);
  });

  it("rejects what isn't a whole JPEG", () => {
    expect(readJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(readJpeg(jpeg(jfif))).toBeNull(); // no size
    const cut = jpeg(jfif, frame(10, 10)).slice(0, 12);
    expect(readJpeg(cut)).toBeNull();
  });
});
