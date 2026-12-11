/**
 * Imports (Admin → Import on the site): photos from a Google Takeout or
 * iCloud export unzipped into the import folder on this PC. Their originals
 * never go through the cloud: the agent copies each one from the import
 * folder into the library, with the same checks as a sync. It only reads the
 * import folder; delete the export yourself once the import is done.
 */
import { createReadStream } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import { isImportPath, type QueuedImport } from "@memoria/shared";
import type { AgentApi } from "./api.ts";
import {
  storeOriginal,
  writeHashed,
  type Log,
  type ReadTakenAt,
  type SyncResult,
} from "./sync.ts";

export interface ImportApi extends Pick<AgentApi, "markArchived"> {
  imports(): Promise<QueuedImport[]>;
}

const sameName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/**
 * The file an import path names. The path starts with the folder chosen on
 * the site: normally the import folder itself, or a folder inside it. Refuses
 * anything that leads outside the import folder (including through links).
 */
export async function importSource(
  importDir: string,
  importPath: string,
): Promise<string> {
  if (!isImportPath(importPath)) {
    throw new Error(`unexpected import path ${importPath}`);
  }
  const root = await realpath(importDir);
  const parts = importPath.split("/");
  const candidates = [join(root, ...parts)];
  if (sameName(parts[0]!, basename(root))) {
    candidates.unshift(join(root, ...parts.slice(1)));
  }
  for (const candidate of candidates) {
    let real: string;
    try {
      real = await realpath(candidate);
    } catch {
      continue;
    }
    if (!real.startsWith(root + sep)) {
      throw new Error(`${importPath} leads outside the import folder`);
    }
    return real;
  }
  throw new Error(
    `${importPath} isn't in the import folder (${importDir}); was it moved or renamed?`,
  );
}

/** Copies every waiting import into the library. A failure is retried on the next run. */
export async function importOnce(
  api: ImportApi,
  libraryDir: string,
  importDir: string | undefined,
  readTakenAt: ReadTakenAt,
  log: Log = console.log,
): Promise<SyncResult> {
  const failures: SyncResult["failures"] = [];
  const triedIds = new Set<string>();
  let saved = 0;

  for (;;) {
    const queue = (await api.imports()).filter((p) => !triedIds.has(p.id));
    if (queue.length === 0) break;
    if (!importDir) {
      const message = `${queue.length}${queue.length === 100 ? "+" : ""} photos are waiting to be imported, but importDir isn't set in config.json`;
      log(message);
      return {
        saved,
        failed: queue.length,
        failures: [{ photoId: queue[0]!.id, message }],
      };
    }

    for (const photo of queue) {
      triedIds.add(photo.id);
      try {
        const source = await importSource(importDir, photo.importPath);
        const path = await storeOriginal(
          api,
          libraryDir,
          photo,
          (tmpPath) => writeHashed(createReadStream(source), tmpPath),
          readTakenAt,
          photo.takenAt,
        );
        saved++;
        log(`imported ${photo.importPath} as ${path}`);
      } catch (error) {
        const message = (error as Error).message;
        failures.push({ photoId: photo.id, message });
        log(`import failed ${photo.id}: ${message}`);
      }
    }
  }
  return { saved, failed: failures.length, failures };
}
