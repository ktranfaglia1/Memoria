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
import { HttpAgentApi } from "./api.ts";
import { DEFAULT_CONFIG_PATH, loadConfig, readConfigFile } from "./config.ts";
import { readTakenAt } from "./exif.ts";
import { acquireLock } from "./lock.ts";
import { syncOnce } from "./sync.ts";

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

  try {
    const api = new HttpAgentApi(config.apiUrl, config.token);
    log(`sync started: API ${config.apiUrl}, library ${config.libraryDir}`);
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await syncOnce(api, config.libraryDir, readTakenAt, log);
        log(`sync done: ${result.saved} saved, ${result.failed} failed`);
        return result.failed > 0 ? 1 : 0;
      } catch (error) {
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay === undefined) {
          log(
            `sync error: ${(error as Error).message}; giving up until the next run`,
          );
          return 1;
        }
        log(
          `sync error: ${(error as Error).message}; retrying in ${delay / 1000}s`,
        );
        await sleep(delay);
      }
    }
  } finally {
    await release();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  log((error as Error).message);
  process.exitCode = 1;
}
