import { describe, expect, it } from "vitest";
import { parseBackupSummary, parseLsFiles, resticPath } from "./restic.ts";

describe("resticPath", () => {
  it("maps a Windows path the way restic stores it", () => {
    expect(resticPath("D:\\Memoria_Archive\\Photos\\2026\\a.jpg")).toBe(
      "/D/Memoria_Archive/Photos/2026/a.jpg",
    );
    expect(resticPath("d:/Library/Photos")).toBe("/D/Library/Photos");
  });

  it("leaves POSIX paths alone", () => {
    expect(resticPath("/home/me/Photos/a.jpg")).toBe("/home/me/Photos/a.jpg");
  });
});

describe("parseBackupSummary", () => {
  it("finds the snapshot id in the summary line", () => {
    const stdout = [
      '{"message_type":"status","percent_done":0.5}',
      "warning: something",
      '{"message_type":"summary","files_new":3,"snapshot_id":"4f1c9a2b8d7e6f50"}',
      "",
    ].join("\n");
    expect(parseBackupSummary(stdout)).toBe("4f1c9a2b8d7e6f50");
  });

  it("returns null without a summary", () => {
    expect(parseBackupSummary('{"message_type":"status"}\n')).toBeNull();
  });
});

describe("parseLsFiles", () => {
  it("lists files with sizes and skips the snapshot line and folders", () => {
    const stdout = [
      '{"time":"2026-12-02T00:00:00Z","id":"abc","struct_type":"snapshot"}',
      '{"name":"Photos","type":"dir","path":"/D/Lib/Photos","struct_type":"node"}',
      '{"name":"a.jpg","type":"file","path":"/D/Lib/Photos/2026/a.jpg","size":1234,"struct_type":"node"}',
    ].join("\n");
    expect([...parseLsFiles(stdout)]).toEqual([
      ["/D/Lib/Photos/2026/a.jpg", 1234],
    ]);
  });
});
