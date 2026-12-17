/**
 * A sync pass, shared by the one-shot run (index.ts) and the live connection
 * (live.ts).
 */
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentRunReport } from "@memoria/shared";
import type { HttpAgentApi } from "./api.ts";
import {
  DEFAULT_CONFIG_PATH,
  loadConfig,
  readConfigFile,
  type AgentConfig,
} from "./config.ts";
import { copyDatabaseIfDue, newestCopyAt } from "./database.ts";
import { readTakenAt } from "./exif.ts";
import { importOnce } from "./imports.ts";
import { acquireLock } from "./lock.ts";
import { moveRemoved, syncOnce } from "./sync.ts";

/** Waits before each retry. Right after a wake the network is often not up yet. */
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 240_000];

export const log = (message: string) =>
  console.log(`${new Date().toISOString()} ${message}`);

/** Loads config.json (or MEMORIA_CONFIG) plus environment overrides. */
export function agentConfig(): AgentConfig {
  return loadConfig(
    process.env,
    readConfigFile(process.env.MEMORIA_CONFIG ?? DEFAULT_CONFIG_PATH),
  );
}

/**
 * One sync pass: saves waiting photos, copies imported ones from the import
 * folder, moves removed originals aside, copies the database if a week has
 * passed, and reports the run. Returns the exit code (1 if anything failed).
 * Only one pass runs at a time, across processes.
 */
export async function runSync(
  config: AgentConfig,
  api: HttpAgentApi,
): Promise<number> {
  const release = await acquireLock(
    join(config.libraryDir, ".memoria-agent.lock"),
  );
  if (!release) {
    log("another sync is already running; nothing to do");
    return 0;
  }

  const startedAt = Date.now();
  let report: AgentRunReport = {
    startedAt,
    finishedAt: startedAt,
    saved: 0,
    failed: 0,
    error: null,
    failures: [],
  };
  try {
    log(`sync started: API ${config.apiUrl}, library ${config.libraryDir}`);
    for (let attempt = 0; ; attempt++) {
      try {
        const synced = await syncOnce(api, config.libraryDir, readTakenAt, log);
        log(`sync done: ${synced.saved} saved, ${synced.failed} failed`);
        const imported = await importOnce(
          api,
          config.libraryDir,
          config.importDir,
          readTakenAt,
          log,
        );
        if (imported.saved + imported.failed > 0) {
          log(
            `imports done: ${imported.saved} copied, ${imported.failed} failed`,
          );
        }
        const result = {
          saved: synced.saved + imported.saved,
          failed: synced.failed + imported.failed,
          failures: [...synced.failures, ...imported.failures],
        };
        try {
          const moved = await moveRemoved(api, config.libraryDir, log);
          if (moved > 0) log(`removals: ${moved} handled`);
        } catch (error) {
          log(`removals error: ${(error as Error).message}; will retry`);
        }
        report = {
          ...report,
          saved: result.saved,
          failed: result.failed,
          failures: result.failures.slice(0, 50).map((f) => ({
            photoId: f.photoId,
            message: f.message.slice(0, 500),
          })),
        };
        await copyDatabaseIfDue(api, config.libraryDir, log);
        return result.failed > 0 ? 1 : 0;
      } catch (error) {
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay === undefined) {
          const message = (error as Error).message;
          log(`sync error: ${message}; giving up until the next run`);
          report = { ...report, error: message.slice(0, 1000) };
          return 1;
        }
        log(
          `sync error: ${(error as Error).message}; retrying in ${delay / 1000}s`,
        );
        await sleep(delay);
      }
    }
  } finally {
    await sendReport(api, {
      ...report,
      finishedAt: Date.now(),
      databaseCopyAt: await newestCopyAt(config.libraryDir).catch(() => null),
    });
    await release();
  }
}

/** Best effort: if the server is unreachable, the local log still has it all. */
async function sendReport(api: HttpAgentApi, report: AgentRunReport) {
  try {
    await api.reportRun(report);
  } catch (error) {
    log(`couldn't send the run report: ${(error as Error).message}`);
  }
}
