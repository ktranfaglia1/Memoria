/**
 * Backs up the photo library to the WD drive with restic.
 *
 *   node src/backup-cli.ts            back up now
 *   node src/backup-cli.ts --verify   test restore (a few photos + a data check)
 *
 * Output goes to the console and to %LOCALAPPDATA%\Memoria\agent.log.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HttpAgentApi } from "./api.ts";
import { prepareRepository, runBackup, runVerify } from "./backup.ts";
import { DEFAULT_CONFIG_PATH, loadConfig, readConfigFile } from "./config.ts";
import { DAY_MS, copyDatabaseIfDue } from "./database.ts";
import { acquireLock } from "./lock.ts";
import { Restic, spawnRunner } from "./restic.ts";

const logDir = join(process.env.LOCALAPPDATA ?? homedir(), "Memoria");
const log = (message: string) => {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  try {
    mkdirSync(logDir, { recursive: true });
    appendFileSync(join(logDir, "agent.log"), `${line}\n`);
  } catch {
    // The console still shows it.
  }
};

async function main(): Promise<number> {
  const config = loadConfig(
    process.env,
    readConfigFile(process.env.MEMORIA_CONFIG ?? DEFAULT_CONFIG_PATH),
  );
  if (!config.backupRepo) {
    throw new Error(
      'Set "backupRepo" in config.json to a folder on the backup drive, e.g. "E:\\\\MemoriaBackup".',
    );
  }
  const release = await acquireLock(
    join(config.libraryDir, ".memoria-agent.lock"),
  );
  if (!release) {
    log("a sync is running right now; try again in a minute");
    return 1;
  }
  try {
    const restic = new Restic(
      spawnRunner(config.resticPath, {
        RESTIC_REPOSITORY: config.backupRepo,
        RESTIC_PASSWORD_FILE: config.backupPasswordFile,
      }),
    );
    const api = new HttpAgentApi(config.apiUrl, config.token);
    const options = { api, restic, libraryDir: config.libraryDir, log };
    await prepareRepository(
      restic,
      config.backupRepo,
      config.backupPasswordFile,
      log,
    );
    if (process.argv.includes("--verify")) {
      return (await runVerify(options)).error ? 1 : 0;
    }
    // So the backup holds today's albums and comments as well as the photos.
    await copyDatabaseIfDue(api, config.libraryDir, log, { maxAge: DAY_MS });
    return (await runBackup(options)).report.error ? 1 : 0;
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
