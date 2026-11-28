import { open, readFile, rm } from "node:fs/promises";

/** A lock older than this is treated as left behind, even if its PID is in use again. */
const STALE_MS = 12 * 60 * 60_000;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only checks that the process exists
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function isStale(path: string, now: number): Promise<boolean> {
  try {
    const { pid, startedAt } = JSON.parse(await readFile(path, "utf8")) as {
      pid?: unknown;
      startedAt?: unknown;
    };
    if (typeof pid !== "number" || typeof startedAt !== "number") return true;
    return now - startedAt > STALE_MS || !isRunning(pid);
  } catch {
    // Gone already (the other run just finished), or unreadable: retry the lock.
    return true;
  }
}

/**
 * Takes the agent lock so that two runs (say, the wake trigger and a manual
 * "Sync now") never work on the library at the same time. Returns a release
 * function, or null when another live run holds the lock. A lock left behind
 * by a crashed run is taken over.
 */
export async function acquireLock(
  path: string,
  now: () => number = Date.now,
): Promise<(() => Promise<void>) | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = await open(path, "wx");
      await file.writeFile(
        JSON.stringify({ pid: process.pid, startedAt: now() }),
      );
      await file.close();
      return () => rm(path, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (attempt > 0 || !(await isStale(path, now()))) return null;
      await rm(path, { force: true });
    }
  }
  return null;
}
