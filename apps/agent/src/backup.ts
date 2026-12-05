import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import type { BackupCandidate, BackupReport } from "@memoria/shared";
import type { BackupApi } from "./api.ts";
import { resticPath, type Restic } from "./restic.ts";
import { sha256OfFile, type Log } from "./sync.ts";

/**
 * Makes sure the WD drive is connected and the restic repository is ready,
 * creating both the repository and its password file on the first run.
 */
export async function prepareRepository(
  restic: Restic,
  repoDir: string,
  passwordFile: string,
  log: Log,
): Promise<void> {
  const root = parse(repoDir).root;
  if (root && !existsSync(root)) {
    throw new Error(
      `The backup drive isn't connected (${root} not found). Plug in the WD drive and try again.`,
    );
  }
  const initialized = existsSync(join(repoDir, "config"));
  if (!existsSync(passwordFile)) {
    if (initialized) {
      throw new Error(
        `The backup exists but its password file is missing: ${passwordFile}. Restore it from where you saved the password.`,
      );
    }
    await mkdir(dirname(passwordFile), { recursive: true });
    const password = randomBytes(24).toString("base64url");
    await writeFile(passwordFile, password, { mode: 0o600 });
    log(`created a backup password in ${passwordFile}`);
    console.log(`
  ************************************************************************
  New backup password (also saved in ${passwordFile}):

      ${password}

  Save it in your password manager now. Without it, the backup on the WD
  drive can't be opened, so a lost PC drive could not be restored.
  ************************************************************************
`);
  }
  if (await restic.isRepository()) return;
  if (initialized) {
    throw new Error(
      "The backup password doesn't open the backup on the WD drive.",
    );
  }
  log(`creating the backup repository in ${repoDir}`);
  await restic.init();
}

export interface BackupOptions {
  api: BackupApi;
  restic: Restic;
  libraryDir: string;
  log: Log;
}

/**
 * Backs up the library's Photos folder, confirms which new photos the
 * snapshot holds (same path and size, after checking each file's SHA-256 on
 * the library drive first), and reports them. The server then deletes their
 * cloud originals.
 */
export async function runBackup({
  api,
  restic,
  libraryDir,
  log,
}: BackupOptions) {
  const startedAt = Date.now();
  let report: BackupReport;
  try {
    const candidates = await api.backupCandidates();
    log(`backup started: ${candidates.length} photos not yet backed up`);

    const ready: BackupCandidate[] = [];
    for (const photo of candidates) {
      const path = join(libraryDir, photo.drivePath);
      try {
        if ((await sha256OfFile(path)) === photo.sha256) ready.push(photo);
        else
          log(
            `skipped ${photo.drivePath}: its contents don't match the upload (kept in the cloud)`,
          );
      } catch {
        log(
          `skipped ${photo.drivePath}: not found on the library drive (kept in the cloud)`,
        );
      }
    }

    const snapshot = await restic.backup(join(libraryDir, "Photos"), [
      ".memoria-tmp",
    ]);
    const files = await restic.listFiles(snapshot);
    const confirmed = ready.filter(
      (photo) =>
        files.get(resticPath(join(libraryDir, photo.drivePath))) === photo.size,
    );
    for (const photo of ready) {
      if (!confirmed.includes(photo))
        log(`not found in snapshot ${snapshot}: ${photo.drivePath}`);
    }
    report = {
      kind: "backup",
      snapshotId: snapshot,
      startedAt,
      finishedAt: Date.now(),
      photoIds: confirmed.map((photo) => photo.id),
      error: null,
    };
  } catch (error) {
    report = {
      kind: "backup",
      snapshotId: null,
      startedAt,
      finishedAt: Date.now(),
      photoIds: [],
      error: (error as Error).message.slice(0, 1000),
    };
  }

  const result = await api.reportBackup(report);
  if (report.error) {
    log(`backup failed: ${report.error}`);
  } else {
    log(
      `backup done: snapshot ${report.snapshotId}, ${result.backedUp} photos newly backed up, ${result.cloudOriginalsDeleted} cloud originals removed`,
    );
  }
  return { report, result };
}

/**
 * A test restore: restores a few random backed-up photos from the latest
 * snapshot into a temporary folder, checks each one's SHA-256, and has
 * restic re-read part of the backup's data.
 */
export async function runVerify(
  { api, restic, libraryDir, log }: BackupOptions,
  sampleSize = 5,
) {
  const startedAt = Date.now();
  const target = await mkdtemp(join(tmpdir(), "memoria-restore-"));
  const matched: string[] = [];
  let error: string | null = null;
  try {
    const sample = await api.backupSample(sampleSize);
    if (sample.length === 0) throw new Error("Nothing has been backed up yet.");
    for (const photo of sample) {
      const inSnapshot = resticPath(join(libraryDir, photo.drivePath));
      await restic.restoreFile("latest", inSnapshot, target);
      const restored = join(target, ...inSnapshot.split("/").filter(Boolean));
      if ((await sha256OfFile(restored)) !== photo.sha256) {
        throw new Error(
          `restored ${photo.drivePath} doesn't match its original`,
        );
      }
      matched.push(photo.id);
      log(`restored and matched ${photo.drivePath}`);
    }
    log("checking 5% of the backup's data…");
    await restic.check("5%");
  } catch (e) {
    error = (e as Error).message.slice(0, 1000);
  } finally {
    await rm(target, { recursive: true, force: true });
  }

  await api.reportBackup({
    kind: "verify",
    snapshotId: null,
    startedAt,
    finishedAt: Date.now(),
    photoIds: matched,
    error,
  });
  log(
    error
      ? `test restore failed: ${error}`
      : `test restore passed: ${matched.length} photos matched`,
  );
  return { matched, error };
}
