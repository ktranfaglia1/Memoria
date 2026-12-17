import type { DatabasePage, DatabaseSchema } from "@memoria/shared";

/**
 * The database as the home PC copies it every week (agent: database.ts):
 * first what it's made of, then each table a page at a time, so no request
 * does much work.
 */
const PAGE = 500;

/** In app_meta: when the home PC's newest copy was made (from its run reports). */
export const DATABASE_COPY_KEY = "database_copy_at";

/** Who is signed in, and half-finished sign-ins: no use in a copy. */
const LEFT_EMPTY = new Set(["sessions", "verifications"]);
/** Google's keys to people's accounts stay out of it too. */
const LEFT_OUT: Record<string, readonly string[]> = {
  accounts: ["access_token", "refresh_token", "id_token", "password"],
};

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** SQLite's and Cloudflare's own tables aren't ours to copy. */
const isOurs = (name: string) =>
  !name.startsWith("sqlite_") && !name.startsWith("_cf_");

export async function databaseSchema(d1: D1Database): Promise<DatabaseSchema> {
  const { results } = await d1
    .prepare(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid",
    )
    .all<{ type: string; name: string; sql: string }>();
  const ours = results.filter((row) => isOurs(row.name));
  return {
    tables: ours
      .filter((row) => row.type === "table")
      .map((row) => ({
        name: row.name,
        sql: row.sql,
        copied: !LEFT_EMPTY.has(row.name),
      })),
    others: ours.filter((row) => row.type !== "table").map((row) => row.sql),
  };
}

/** Rows after `after`, in rowid order; null if there's no such table to copy. */
export async function databasePage(
  d1: D1Database,
  table: string,
  after: number,
): Promise<DatabasePage | null> {
  const known = (await databaseSchema(d1)).tables;
  // The name goes into the SQL, so only one the database itself listed.
  if (!known.some((t) => t.name === table && t.copied)) return null;
  const { results } = await d1
    .prepare(
      `SELECT rowid AS "_rowid", * FROM ${quoted(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`,
    )
    .bind(after)
    .all<Record<string, string | number | null>>();
  const last = results.at(-1);
  return {
    rows: results.map((row) => {
      const copy = { ...row };
      delete copy._rowid;
      for (const column of LEFT_OUT[table] ?? []) {
        if (column in copy) copy[column] = null;
      }
      return copy;
    }),
    next: last && results.length === PAGE ? Number(last._rowid) : null,
  };
}
