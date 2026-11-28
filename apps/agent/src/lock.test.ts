import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acquireLock } from "./lock.ts";

let dir: string;
let path: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "memoria-lock-"));
  path = join(dir, "agent.lock");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("acquireLock", () => {
  it("lets only one run hold the lock until it is released", async () => {
    const release = await acquireLock(path);
    expect(release).not.toBeNull();
    expect(JSON.parse(await readFile(path, "utf8")).pid).toBe(process.pid);
    expect(await acquireLock(path)).toBeNull();

    await release?.();
    const again = await acquireLock(path);
    expect(again).not.toBeNull();
    await again?.();
  });

  it("takes over a lock left by a process that is gone", async () => {
    // PID 2^31-2 is far above any real PID on Linux, macOS or Windows.
    await writeFile(
      path,
      JSON.stringify({ pid: 2 ** 31 - 2, startedAt: Date.now() }),
    );
    expect(await acquireLock(path)).not.toBeNull();
  });

  it("takes over a lock older than 12 hours", async () => {
    await writeFile(path, JSON.stringify({ pid: process.pid, startedAt: 0 }));
    expect(await acquireLock(path)).not.toBeNull();
  });

  it("takes over an unreadable lock", async () => {
    await writeFile(path, "not json");
    expect(await acquireLock(path)).not.toBeNull();
  });
});
