import { spawn } from "node:child_process";

/** Runs restic and collects its output. A fake implements it in tests. */
export type ResticRunner = (
  args: string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

export function spawnRunner(
  program: string,
  env: Record<string, string>,
): ResticRunner {
  return (args) =>
    new Promise((resolve, reject) => {
      const child = spawn(program, args, {
        env: { ...process.env, ...env },
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      child.on("error", (error) =>
        reject(
          (error as NodeJS.ErrnoException).code === "ENOENT"
            ? new Error(
                `restic not found ("${program}"). Install it with: winget install restic.restic`,
              )
            : error,
        ),
      );
      child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    });
}

/**
 * How restic names a local path inside a snapshot: on Windows,
 * D:\Memoria_Archive\Photos becomes /D/Memoria_Archive/Photos.
 */
export function resticPath(localPath: string): string {
  const windows = localPath.match(/^([A-Za-z]):[\\/](.*)$/);
  if (windows)
    return `/${windows[1]!.toUpperCase()}/${windows[2]!.replace(/\\/g, "/")}`;
  return localPath.replace(/\\/g, "/");
}

/** The snapshot id from `restic backup --json` (its final "summary" line). */
export function parseBackupSummary(stdout: string): string | null {
  for (const line of stdout.split("\n").reverse()) {
    try {
      const message = JSON.parse(line) as {
        message_type?: string;
        snapshot_id?: string;
      };
      if (message.message_type === "summary" && message.snapshot_id) {
        return message.snapshot_id;
      }
    } catch {
      // not JSON (progress or a warning)
    }
  }
  return null;
}

/** File paths and sizes listed by `restic ls <snapshot> --json`. */
export function parseLsFiles(stdout: string): Map<string, number> {
  const files = new Map<string, number>();
  for (const line of stdout.split("\n")) {
    try {
      const node = JSON.parse(line) as {
        type?: string;
        path?: string;
        size?: number;
      };
      if (node.type === "file" && node.path)
        files.set(node.path, node.size ?? -1);
    } catch {
      // ignore
    }
  }
  return files;
}

function fail(what: string, result: { code: number; stderr: string }): never {
  const detail = result.stderr.trim().split("\n").slice(-3).join(" ");
  throw new Error(`restic ${what} failed (exit ${result.code}): ${detail}`);
}

export class Restic {
  readonly #run: ResticRunner;
  constructor(run: ResticRunner) {
    this.#run = run;
  }

  /** True when the repository exists and the password opens it. */
  async isRepository(): Promise<boolean> {
    return (await this.#run(["cat", "config"])).code === 0;
  }

  async init(): Promise<void> {
    const result = await this.#run(["init"]);
    if (result.code !== 0) fail("init", result);
  }

  /** Backs up `path` and returns the new snapshot's id. */
  async backup(path: string, excludes: string[]): Promise<string> {
    const args = ["backup", path, "--json", "--tag", "memoria"];
    for (const exclude of excludes) args.push("--exclude", exclude);
    const result = await this.#run(args);
    // Exit 3: some files couldn't be read; the snapshot exists but is incomplete.
    if (result.code !== 0 && result.code !== 3) fail("backup", result);
    const snapshot = parseBackupSummary(result.stdout);
    if (!snapshot)
      throw new Error("restic backup finished without a snapshot id");
    return snapshot;
  }

  async listFiles(snapshot: string): Promise<Map<string, number>> {
    const result = await this.#run(["ls", snapshot, "--json"]);
    if (result.code !== 0) fail("ls", result);
    return parseLsFiles(result.stdout);
  }

  async restoreFile(
    snapshot: string,
    snapshotPath: string,
    target: string,
  ): Promise<void> {
    const result = await this.#run([
      "restore",
      snapshot,
      "--target",
      target,
      "--include",
      snapshotPath,
    ]);
    if (result.code !== 0) fail("restore", result);
  }

  /** Checks the repository's structure and re-reads a share of its data. */
  async check(readDataSubset: string): Promise<void> {
    const result = await this.#run([
      "check",
      `--read-data-subset=${readDataSubset}`,
    ]);
    if (result.code !== 0) fail("check", result);
  }
}
