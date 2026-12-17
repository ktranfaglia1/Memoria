/**
 * A copy of the site's database every week: albums, comments, favorites, who
 * added what and every photo's details, which no photo file holds. It goes in
 * the library's Photos folder, so the WD drive backup takes it too.
 *
 * The rows arrive table by table while the site is in use, so they're put
 * together in a real SQLite database here, checked, and written out as plain
 * SQL that D1 can load (see "Restoring the database" in the README).
 */
import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import type { DatabasePage, DatabaseSchema } from "@memoria/shared";
import type { Log } from "./sync.ts";

export interface DatabaseApi {
  databaseSchema(): Promise<DatabaseSchema>;
  databasePage(table: string, after: number): Promise<DatabasePage>;
}

export const DATABASE_DIR = "Photos/Memoria database";
const NAME = /^memoria-(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)\.sql\.gz$/;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const COPY_EVERY_MS = 7 * DAY_MS;

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

const literal = (value: unknown): string => {
  if (value === null) return "NULL";
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (typeof value === "number" || typeof value === "bigint")
    return String(value);
  throw new Error(`a ${typeof value} can't be written to the copy`);
};

/** When the newest copy was made (UTC, from its name), or null. */
export async function newestCopyAt(libraryDir: string): Promise<number | null> {
  let names: string[];
  try {
    names = await readdir(join(libraryDir, DATABASE_DIR));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const times = names.flatMap((name) => {
    const parts = NAME.exec(name)?.slice(1).map(Number);
    if (!parts) return [];
    const [year, month, day, hour, minute] = parts as [
      number,
      number,
      number,
      number,
      number,
    ];
    return [Date.UTC(year, month - 1, day, hour, minute)];
  });
  return times.length > 0 ? Math.max(...times) : null;
}

const userTables = (db: DatabaseSync) =>
  db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
    )
    .all() as { name: string; sql: string }[];

const countRows = (db: DatabaseSync) =>
  Object.fromEntries(
    userTables(db).map(({ name }) => [
      name,
      (
        db.prepare(`SELECT count(*) AS n FROM ${quoted(name)}`).get() as {
          n: number;
        }
      ).n,
    ]),
  );

/** Tables with the ones they refer to first, so rows can go in as they come. */
function parentsFirst(db: DatabaseSync) {
  const tables = new Map(userTables(db).map((t) => [t.name, t]));
  const sorted = new Set<{ name: string; sql: string }>();
  const visit = (name: string, path: string[]) => {
    const table = tables.get(name);
    if (!table || sorted.has(table) || path.includes(name)) return;
    for (const key of db
      .prepare(`PRAGMA foreign_key_list(${quoted(name)})`)
      .all() as { table: string }[]) {
      visit(key.table, [...path, name]);
    }
    sorted.add(table);
  };
  for (const name of tables.keys()) visit(name, []);
  return [...sorted];
}

/** Throws unless the database is whole and nothing refers to a missing row. */
function check(db: DatabaseSync) {
  const result = db.prepare("PRAGMA integrity_check").get() as {
    integrity_check: string;
  };
  if (result.integrity_check !== "ok") throw new Error("it's damaged");
  if (db.prepare("PRAGMA foreign_key_check").all().length > 0)
    throw new Error("it refers to rows it doesn't have");
}

/** Every row the site has, in a database of our own. */
async function gather(
  api: DatabaseApi,
): Promise<{ db: DatabaseSync; others: string[] }> {
  const { tables, others } = await api.databaseSchema();
  const db = new DatabaseSync(":memory:", {
    enableForeignKeyConstraints: false,
  });
  for (const table of tables) db.exec(table.sql);
  for (const table of tables) {
    if (!table.copied) continue;
    for (let after: number | null = 0; after !== null;) {
      const page: DatabasePage = await api.databasePage(table.name, after);
      for (const row of page.rows) {
        const columns = Object.keys(row);
        // A row can't come twice, but one replaced between pages could clash.
        db.prepare(
          `INSERT OR IGNORE INTO ${quoted(table.name)} (${columns.map(quoted).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        ).run(...(Object.values(row) as SQLInputValue[]));
      }
      if (page.next !== null && page.next <= after)
        throw new Error(`${table.name}: the pages don't advance`);
      after = page.next;
    }
  }
  for (const sql of others) db.exec(sql);

  // Something deleted on the site while this ran can leave rows about it.
  for (;;) {
    const stray = db.prepare("PRAGMA foreign_key_check").all() as {
      table: string;
      rowid: number;
    }[];
    if (stray.length === 0) break;
    for (const { table, rowid } of stray)
      db.prepare(`DELETE FROM ${quoted(table)} WHERE rowid = ?`).run(rowid);
  }
  return { db, others };
}

/** The whole database as SQL, one row to a statement. */
export function toSql(db: DatabaseSync, others: string[]): string {
  const lines = ["PRAGMA defer_foreign_keys=TRUE;"];
  const tables = parentsFirst(db);
  for (const { sql } of tables) lines.push(`${sql};`);
  for (const { name } of tables) {
    for (const row of db.prepare(`SELECT * FROM ${quoted(name)}`).iterate()) {
      lines.push(
        `INSERT INTO ${quoted(name)} (${Object.keys(row).map(quoted).join(", ")}) VALUES (${Object.values(row).map(literal).join(", ")});`,
      );
    }
  }
  for (const sql of others) lines.push(`${sql};`);
  return `${lines.join("\n")}\n`;
}

/** Loads a copy's SQL from nothing, as a restore would, and checks it. */
export function loadCopy(sql: string): Record<string, number> {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql);
    check(db);
    return countRows(db);
  } finally {
    db.close();
  }
}

/**
 * Makes a copy, proves it loads, and saves it. Never replaces or removes an
 * earlier one: they're small. Returns its path inside the library.
 */
export async function copyDatabase(
  api: DatabaseApi,
  libraryDir: string,
  log: Log,
  now = Date.now(),
): Promise<string> {
  const { db, others } = await gather(api);
  let sql: string;
  let rows: Record<string, number>;
  try {
    sql = toSql(db, others);
    rows = countRows(db);
  } finally {
    db.close();
  }
  if (JSON.stringify(sorted(loadCopy(sql))) !== JSON.stringify(sorted(rows)))
    throw new Error("it didn't load back with every row");

  const bytes = gzipSync(sql);
  const stamp = new Date(now).toISOString().slice(0, 16);
  const name = `memoria-${stamp.replace("T", "-").replace(":", "")}.sql.gz`;
  const dir = join(libraryDir, DATABASE_DIR);
  const tmpDir = join(libraryDir, ".memoria-tmp");
  await mkdir(dir, { recursive: true });
  await mkdir(tmpDir, { recursive: true });
  const tmpPath = join(tmpDir, `${name}.part`);
  try {
    const file = await open(tmpPath, "w");
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    const hash = (data: Uint8Array) =>
      createHash("sha256").update(data).digest("hex");
    if (hash(await readFile(tmpPath)) !== hash(bytes))
      throw new Error("the saved file doesn't match");
    const path = join(dir, name);
    const taken = await access(path).then(
      () => true,
      () => false,
    );
    if (taken) throw new Error("there's already one from this minute");
    await rename(tmpPath, path);
  } finally {
    await rm(tmpPath, { force: true });
  }
  log(
    `database copied: ${DATABASE_DIR}/${name} (${rows.photos ?? 0} photos, ${rows.albums ?? 0} albums, ${rows.comments ?? 0} comments)`,
  );
  return `${DATABASE_DIR}/${name}`;
}

const sorted = (counts: Record<string, number>) =>
  Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1));

/**
 * Makes a copy if the newest is older than `maxAge`. A failure is only
 * logged: photos matter more, and the next run tries again.
 */
export async function copyDatabaseIfDue(
  api: DatabaseApi,
  libraryDir: string,
  log: Log,
  { maxAge = COPY_EVERY_MS, now = Date.now() } = {},
): Promise<void> {
  try {
    const newest = await newestCopyAt(libraryDir);
    if (newest !== null && now - newest < maxAge) return;
    await copyDatabase(api, libraryDir, log, now);
  } catch (error) {
    log(`couldn't copy the database: ${(error as Error).message}; will retry`);
  }
}

/** A saved copy's SQL, after checking that it loads. */
export async function readCopy(path: string): Promise<string> {
  const sql = gunzipSync(await readFile(path)).toString("utf8");
  loadCopy(sql);
  return sql;
}
