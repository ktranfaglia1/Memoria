import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readTakenAt } from "./exif.ts";

/** A minimal JPEG whose only metadata is EXIF DateTimeOriginal. */
function jpegWithDateTaken(value: string): Buffer {
  const date = Buffer.from(`${value}\0`, "ascii"); // 20 bytes
  const tiff = Buffer.alloc(8 + 18 + 18 + date.length);
  tiff.write("MM", 0, "ascii"); // big-endian
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // IFD0 offset
  // IFD0: one entry pointing at the Exif IFD.
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x8769, 10);
  tiff.writeUInt16BE(4, 12); // LONG
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt32BE(26, 18);
  tiff.writeUInt32BE(0, 22); // no next IFD
  // Exif IFD: DateTimeOriginal (ASCII) stored after the IFD.
  tiff.writeUInt16BE(1, 26);
  tiff.writeUInt16BE(0x9003, 28);
  tiff.writeUInt16BE(2, 30); // ASCII
  tiff.writeUInt32BE(date.length, 32);
  tiff.writeUInt32BE(44, 36);
  tiff.writeUInt32BE(0, 40);
  date.copy(tiff, 44);

  const payload = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app1,
    payload,
    Buffer.from([0xff, 0xd9]),
  ]);
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "memoria-exif-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("readTakenAt", () => {
  it("reads DateTimeOriginal as local time", async () => {
    const path = join(dir, "photo.jpg");
    await writeFile(path, jpegWithDateTaken("2019:07:04 18:30:00"));
    expect(await readTakenAt(path)).toBe(
      new Date(2019, 6, 4, 18, 30).getTime(),
    );
  });

  it("returns null for a file without EXIF", async () => {
    const path = join(dir, "plain.jpg");
    await writeFile(path, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    expect(await readTakenAt(path)).toBeNull();
  });

  it("reads a video's recording time from its header", async () => {
    const when = Date.UTC(2024, 6, 4, 18, 30);
    const box = (type: string, body: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(8 + body.length, 0);
      head.write(type, 4, "ascii");
      return Buffer.concat([head, body]);
    };
    const mvhd = Buffer.alloc(20);
    mvhd.writeUInt32BE(when / 1000 + 2_082_844_800, 4);
    const path = join(dir, "clip.mov");
    await writeFile(
      path,
      Buffer.concat([
        box("ftyp", Buffer.from("qt  ")),
        box("mdat", Buffer.alloc(4096)),
        box("moov", box("mvhd", mvhd)),
      ]),
    );
    expect(await readTakenAt(path, "video/quicktime")).toBe(when);
  });
});
