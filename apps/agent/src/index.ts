/**
 * Memoria sync agent for the home Windows PC. Each run saves the photos waiting
 * in the cloud inbox to the library drive, verifying each one's SHA-256, then
 * exits. Task Scheduler starts it at startup, on wake from sleep, and on demand.
 * (live.ts keeps a connection open instead, so the site can ask for a sync.)
 *
 *   node src/index.ts   one sync pass (exit code 1 if anything failed)
 */
import { HttpAgentApi } from "./api.ts";
import { agentConfig, log, runSync } from "./run.ts";

try {
  const config = agentConfig();
  process.exitCode = await runSync(
    config,
    new HttpAgentApi(config.apiUrl, config.token),
  );
} catch (error) {
  log((error as Error).message);
  process.exitCode = 1;
}
