import { describe, expect, it } from "vitest";
import {
  MAX_PHOTO_BYTES,
  UPLOAD_PART_BYTES,
  needsParts,
  partCount,
  partRange,
} from "./photos.ts";

describe("multipart uploads", () => {
  it("only splits files too large for one request", () => {
    expect(needsParts(MAX_PHOTO_BYTES)).toBe(false);
    expect(needsParts(MAX_PHOTO_BYTES + 1)).toBe(true);
  });

  it("covers the whole file with parts, the last one short", () => {
    const size = UPLOAD_PART_BYTES * 2 + 123;
    expect(partCount(size)).toBe(3);
    expect(partRange(size, 1)).toEqual({ start: 0, end: UPLOAD_PART_BYTES });
    expect(partRange(size, 3)).toEqual({
      start: UPLOAD_PART_BYTES * 2,
      end: size,
    });
    expect(partRange(size, 0)).toBeNull();
    expect(partRange(size, 4)).toBeNull();
    expect(partRange(size, 1.5)).toBeNull();
  });

  it("uses exact multiples without an empty last part", () => {
    expect(partCount(UPLOAD_PART_BYTES * 2)).toBe(2);
  });
});
