/**
 * The site's database, copied to the library folder.
 *
 *   node src/database-cli.ts                   make a copy now
 *   node src/database-cli.ts --unpack <file>   check a copy and write its .sql
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { HttpAgentApi } from "./api.ts";
import { copyDatabase, readCopy } from "./database.ts";
import { acquireLock } from "./lock.ts";
import { agentConfig, log } from "./run.ts";

async function main(): Promise<number> {
  const unpack = process.argv.indexOf("--unpack");
  if (unpack > 0) {
    const path = process.argv[unpack + 1];
    if (!path?.endsWith(".sql.gz"))
      throw new Error(
        "Name a copy, e.g. --unpack memoria-2026-12-20-0412.sql.gz",
      );
    const out = path.slice(0, -".gz".length);
    // "wx": never over an existing file.
    await writeFile(out, await readCopy(path), { flag: "wx", mode: 0o600 });
    log(`the copy is good; unpacked to ${out}`);
    return 0;
  }
  const config = agentConfig();
  const release = await acquireLock(
    join(config.libraryDir, ".memoria-agent.lock"),
  );
  if (!release) {
    log("a sync is running right now; try again in a minute");
    return 1;
  }
  try {
    await copyDatabase(
      new HttpAgentApi(config.apiUrl, config.token),
      config.libraryDir,
      log,
    );
    return 0;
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
