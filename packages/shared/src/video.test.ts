import { describe, expect, it } from "vitest";
import { readVideoCreatedAt, type ReadAt } from "./video.ts";

const MAC_EPOCH_OFFSET = 2_082_844_800;

function box(type: string, ...contents: Uint8Array[]): Uint8Array {
  const body = concat(...contents);
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(body, 8);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function mvhd(when: Date, version: 0 | 1 = 0): Uint8Array {
  const seconds = when.getTime() / 1000 + MAC_EPOCH_OFFSET;
  const data = new Uint8Array(version === 1 ? 28 : 20);
  const view = new DataView(data.buffer);
  data[0] = version;
  if (version === 1) view.setBigUint64(4, BigInt(seconds));
  else view.setUint32(4, seconds);
  return box("mvhd", data);
}

const reader =
  (bytes: Uint8Array): ReadAt =>
  async (offset, length) =>
    bytes.slice(offset, offset + length);

const when = new Date(Date.UTC(2024, 6, 4, 18, 30, 0));

describe("readVideoCreatedAt", () => {
  it("reads mvhd inside moov, after other boxes", async () => {
    const file = concat(
      box("ftyp", new TextEncoder().encode("qt  ")),
      box("mdat", new Uint8Array(1000)),
      box("moov", box("udta", new Uint8Array(4)), mvhd(when)),
    );
    expect(await readVideoCreatedAt(reader(file), file.length)).toBe(
      when.getTime(),
    );
  });

  it("reads 64-bit (version 1) times", async () => {
    const file = concat(box("ftyp"), box("moov", mvhd(when, 1)));
    expect(await readVideoCreatedAt(reader(file), file.length)).toBe(
      when.getTime(),
    );
  });

  it("returns null without a creation time", async () => {
    const empty = concat(
      box("ftyp"),
      box("moov", box("mvhd", new Uint8Array(20))),
    );
    expect(await readVideoCreatedAt(reader(empty), empty.length)).toBeNull();
    const noMoov = concat(box("ftyp"), box("mdat", new Uint8Array(10)));
    expect(await readVideoCreatedAt(reader(noMoov), noMoov.length)).toBeNull();
  });

  it("survives garbage", async () => {
    const junk = new Uint8Array([0, 0, 0, 3, 1, 2, 3, 4, 5, 6]);
    expect(await readVideoCreatedAt(reader(junk), junk.length)).toBeNull();
  });
});
