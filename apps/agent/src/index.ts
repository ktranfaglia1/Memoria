/**
 * Memoria sync agent for the home Windows PC. Each run saves the photos waiting
 * in the cloud inbox to the library drive, verifying each one's SHA-256, then
 * exits. Task Scheduler starts it at startup, on wake from sleep, and on demand;
 * nothing polls in the background.
 *
 *   node src/index.ts   one sync pass (exit code 1 if anything failed)
 */
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentRunReport } from "@memoria/shared";
import { HttpAgentApi } from "./api.ts";
import { DEFAULT_CONFIG_PATH, loadConfig, readConfigFile } from "./config.ts";
import { readTakenAt } from "./exif.ts";
import { acquireLock } from "./lock.ts";
import { moveRemoved, syncOnce } from "./sync.ts";

/** Waits before each retry. Right after a wake the network is often not up yet. */
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 240_000];

const log = (message: string) =>
  console.log(`${new Date().toISOString()} ${message}`);

async function main(): Promise<number> {
  const config = loadConfig(
    process.env,
    readConfigFile(process.env.MEMORIA_CONFIG ?? DEFAULT_CONFIG_PATH),
  );
  const release = await acquireLock(
    join(config.libraryDir, ".memoria-agent.lock"),
  );
  if (!release) {
    log("another sync is already running; nothing to do");
    return 0;
  }

  const api = new HttpAgentApi(config.apiUrl, config.token);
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
        const result = await syncOnce(api, config.libraryDir, readTakenAt, log);
        log(`sync done: ${result.saved} saved, ${result.failed} failed`);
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
    await sendReport(api, { ...report, finishedAt: Date.now() });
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

try {
  process.exitCode = await main();
} catch (error) {
  log((error as Error).message);
  process.exitCode = 1;
}
