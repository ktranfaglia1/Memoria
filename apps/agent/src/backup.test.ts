import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { BackupCandidate, BackupReport } from "@memoria/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BackupApi } from "./api.ts";
import { prepareRepository, runBackup, runVerify } from "./backup.ts";
import { Restic, resticPath, type ResticRunner } from "./restic.ts";

const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const silent = () => {};

/** A stand-in for restic: "snapshots" are folder copies inside the repo dir. */
function fakeRestic(
  repoDir: string,
  options: { dropFromSnapshot?: string } = {},
): ResticRunner {
  let latest: string | null = null;
  return async (args) => {
    const [command] = args;
    if (command === "cat") {
      return existsSync(join(repoDir, "config"))
        ? { code: 0, stdout: "{}", stderr: "" }
        : { code: 1, stdout: "", stderr: "Fatal: repository does not exist" };
    }
    if (command === "init") {
      await mkdir(repoDir, { recursive: true });
      await writeFile(join(repoDir, "config"), "fake");
      return { code: 0, stdout: "", stderr: "" };
    }
    if (command === "backup") {
      const source = args[1]!;
      latest =
        `${(Math.random() * 1e16).toString(16).padStart(14, "0")}aa`.slice(
          0,
          16,
        );
      const copy = async (dir: string) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) await copy(full);
          else if (!full.endsWith(options.dropFromSnapshot ?? "\0")) {
            const to = join(repoDir, latest!, relative("/", full));
            await mkdir(dirname(to), { recursive: true });
            await copyFile(full, to);
          }
        }
      };
      await copy(source);
      return {
        code: 0,
        stdout: `{"message_type":"summary","snapshot_id":"${latest}"}\n`,
        stderr: "",
      };
    }
    if (command === "ls") {
      const lines: string[] = [];
      const walk = async (dir: string) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) await walk(full);
          else {
            const path = resticPath(
              "/" + relative(join(repoDir, args[1]!), full),
            );
            lines.push(
              JSON.stringify({
                type: "file",
                path,
                size: (await stat(full)).size,
              }),
            );
          }
        }
      };
      await walk(join(repoDir, args[1]!));
      return { code: 0, stdout: lines.join("\n"), stderr: "" };
    }
    if (command === "restore") {
      const target = args[3]!;
      const path = args[5]!;
      const from = join(repoDir, latest!, path);
      const to = join(target, path);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
      return { code: 0, stdout: "", stderr: "" };
    }
    if (command === "check")
      return { code: 0, stdout: "no errors", stderr: "" };
    return { code: 1, stdout: "", stderr: `unknown ${command}` };
  };
}

class FakeApi implements BackupApi {
  candidates: BackupCandidate[] = [];
  reports: BackupReport[] = [];
  backedUp = new Set<string>();
  async backupCandidates() {
    return this.candidates.filter((c) => !this.backedUp.has(c.id));
  }
  async backupSample(n: number) {
    return this.candidates.filter((c) => this.backedUp.has(c.id)).slice(0, n);
  }
  async reportBackup(report: BackupReport) {
    this.reports.push(report);
    if (report.kind === "backup" && !report.error)
      for (const id of report.photoIds) this.backedUp.add(id);
    return {
      backedUp: report.kind === "backup" ? report.photoIds.length : 0,
      cloudOriginalsDeleted: 0,
    };
  }
}

let dir: string;
let library: string;
let repo: string;
let api: FakeApi;

async function addPhoto(
  id: string,
  contents: string,
): Promise<BackupCandidate> {
  const data = Buffer.from(contents);
  const drivePath = `Photos/2026/2026-11-27_${id}.jpg`;
  await mkdir(join(library, "Photos/2026"), { recursive: true });
  await writeFile(join(library, drivePath), data);
  const photo = { id, sha256: sha(data), size: data.length, drivePath };
  api.candidates.push(photo);
  return photo;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "memoria-backup-"));
  library = join(dir, "library");
  repo = join(dir, "repo");
  api = new FakeApi();
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("prepareRepository", () => {
  it("creates the password file and repository on the first run, then reuses them", async () => {
    const restic = new Restic(fakeRestic(repo));
    const passwordFile = join(dir, "secret", "password.txt");
    await prepareRepository(restic, repo, passwordFile, silent);
    expect(existsSync(passwordFile)).toBe(true);
    expect(existsSync(join(repo, "config"))).toBe(true);
    await prepareRepository(restic, repo, passwordFile, silent);
  });

  it("refuses to continue when the repository exists but the password file is gone", async () => {
    await mkdir(repo, { recursive: true });
    await writeFile(join(repo, "config"), "fake");
    const restic = new Restic(fakeRestic(repo));
    await expect(
      prepareRepository(restic, repo, join(dir, "missing.txt"), silent),
    ).rejects.toThrow(/password file is missing/);
  });
});

describe("runBackup", () => {
  it("reports only photos confirmed in the snapshot with matching contents", async () => {
    const good = await addPhoto("aaaaaaaaaaaaaaaa", "first photo");
    const changed = await addPhoto("bbbbbbbbbbbbbbbb", "second photo");
    await writeFile(join(library, changed.drivePath), "corrupted!!!");
    const missing = await addPhoto("cccccccccccccccc", "third photo");
    await rm(join(library, missing.drivePath));
    const dropped = await addPhoto("dddddddddddddddd", "fourth photo");

    const restic = new Restic(
      fakeRestic(repo, {
        dropFromSnapshot: dropped.drivePath.split("/").pop(),
      }),
    );
    await prepareRepository(restic, repo, join(dir, "pw.txt"), silent);
    const { report } = await runBackup({
      api,
      restic,
      libraryDir: library,
      log: silent,
    });

    expect(report.error).toBeNull();
    expect(report.snapshotId).toMatch(/^[0-9a-f]+$/);
    expect(report.photoIds).toEqual([good.id]);
  });

  it("reports a failure without confirming anything when restic fails", async () => {
    await addPhoto("aaaaaaaaaaaaaaaa", "first photo");
    const restic = new Restic(async () => ({
      code: 1,
      stdout: "",
      stderr: "Fatal: unable to open repository",
    }));
    const { report } = await runBackup({
      api,
      restic,
      libraryDir: library,
      log: silent,
    });
    expect(report.photoIds).toEqual([]);
    expect(report.error).toMatch(/unable to open repository/);
  });
});

describe("runVerify", () => {
  it("restores backed-up photos and checks their hashes", async () => {
    await addPhoto("aaaaaaaaaaaaaaaa", "first photo");
    await addPhoto("bbbbbbbbbbbbbbbb", "second photo");
    const restic = new Restic(fakeRestic(repo));
    await prepareRepository(restic, repo, join(dir, "pw.txt"), silent);
    await runBackup({ api, restic, libraryDir: library, log: silent });

    const { matched, error } = await runVerify({
      api,
      restic,
      libraryDir: library,
      log: silent,
    });
    expect(error).toBeNull();
    expect(matched).toHaveLength(2);
    expect(api.reports.at(-1)).toMatchObject({ kind: "verify", error: null });
  });

  it("fails when nothing is backed up yet", async () => {
    const restic = new Restic(fakeRestic(repo));
    const { error } = await runVerify({
      api,
      restic,
      libraryDir: library,
      log: silent,
    });
    expect(error).toMatch(/Nothing has been backed up/);
  });
});
