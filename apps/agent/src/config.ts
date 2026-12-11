import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/**
 * Settings come from a JSON file (default: apps/agent/config.json, git-ignored;
 * see config.example.json), with environment variables taking precedence.
 * The token is a secret: keep the file in a folder only your Windows user can read.
 */
const AgentConfig = z.object({
  apiUrl: z.url().default("https://memoria.kyletranfaglia.top"),
  libraryDir: z.string().min(1, "libraryDir (MEMORIA_LIBRARY_DIR) is required"),
  token: z
    .string("token (MEMORIA_AGENT_TOKEN) is required")
    .trim()
    .min(
      43,
      "token is too short: paste the whole 43-character token printed by token:new",
    ),
  /** The restic repository on the WD drive, e.g. E:\\MemoriaBackup. Needed only for backups. */
  backupRepo: z.string().min(1).optional(),
  /** The backup's password file. Without this password the backup can't be read. */
  backupPasswordFile: z
    .string()
    .min(1)
    .default(
      join(
        process.env.LOCALAPPDATA ?? homedir(),
        "Memoria",
        "backup-password.txt",
      ),
    ),
  /**
   * Where Google Takeout or iCloud exports are unzipped for Admin → Import,
   * e.g. F:\\Memoria_Import. The agent only reads it.
   */
  importDir: z.string().min(1).optional(),
  /** The restic program (installed with: winget install restic.restic). */
  resticPath: z.string().min(1).default("restic"),
});

export type AgentConfig = z.infer<typeof AgentConfig>;

export const DEFAULT_CONFIG_PATH = fileURLToPath(
  new URL("../config.json", import.meta.url),
);

export function readConfigFile(path: string): Record<string, unknown> {
  try {
    // Notepad and PowerShell 5 can save UTF-8 with a byte-order mark, which JSON.parse rejects.
    const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Couldn't read ${path}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

export function loadConfig(
  env: Record<string, string | undefined>,
  file: Record<string, unknown> = {},
): AgentConfig {
  const result = AgentConfig.safeParse({
    ...file,
    ...(env.MEMORIA_API_URL && { apiUrl: env.MEMORIA_API_URL }),
    ...(env.MEMORIA_LIBRARY_DIR && { libraryDir: env.MEMORIA_LIBRARY_DIR }),
    ...(env.MEMORIA_AGENT_TOKEN && { token: env.MEMORIA_AGENT_TOKEN }),
    ...(env.MEMORIA_BACKUP_REPO && { backupRepo: env.MEMORIA_BACKUP_REPO }),
    ...(env.MEMORIA_IMPORT_DIR && { importDir: env.MEMORIA_IMPORT_DIR }),
  });
  if (!result.success) {
    throw new Error(`Invalid agent config:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
