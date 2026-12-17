import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  COPY_EVERY_MS,
  DATABASE_DIR,
  copyDatabaseIfDue,
  loadCopy,
  newestCopyAt,
  readCopy,
  type DatabaseApi,
} from "./database.ts";

const NOW = Date.UTC(2026, 11, 20, 4, 12);
let dir: string;
let lines: string[];
const log = (line: string) => lines.push(line);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "memoria-db-"));
  lines = [];
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** A small site: comments come before the photos they're about. */
function fakeApi(
  rows: Record<string, Record<string, string | number | null>[]> = {},
): DatabaseApi {
  const data: typeof rows = {
    comments: [{ id: "c1", photo_id: "p1", body: "It's\nlovely; '❤️'" }],
    photos: [
      { id: "p1", taken_at: null },
      { id: "p2", taken_at: -5 },
      { id: "p3", taken_at: 1.5 },
    ],
    ...rows,
  };
  return {
    databaseSchema: () =>
      Promise.resolve({
        tables: [
          {
            name: "comments",
            sql: "CREATE TABLE comments (id TEXT PRIMARY KEY, photo_id TEXT NOT NULL REFERENCES photos (id), body TEXT)",
            copied: true,
          },
          {
            name: "photos",
            sql: "CREATE TABLE photos (id TEXT PRIMARY KEY, taken_at INTEGER)",
            copied: true,
          },
          {
            name: "sessions",
            sql: "CREATE TABLE sessions (id TEXT PRIMARY KEY)",
            copied: false,
          },
        ],
        others: ["CREATE INDEX taken ON photos (coalesce(taken_at, 0), id)"],
      }),
    // Two rows to a page.
    databasePage: (table, after) => {
      const all = data[table];
      if (!all) throw new Error(`asked for ${table}`);
      return Promise.resolve({
        rows: all.slice(after, after + 2),
        next: after + 2 < all.length ? after + 2 : null,
      });
    },
  };
}

const copies = () => readdir(join(dir, DATABASE_DIR));

describe("copyDatabaseIfDue", () => {
  it("saves a copy that loads back with every row", async () => {
    await copyDatabaseIfDue(fakeApi(), dir, log, { now: NOW });
    expect(await copies()).toEqual(["memoria-2026-12-20-0412.sql.gz"]);
    expect(await newestCopyAt(dir)).toBe(NOW);
    const sql = await readCopy(
      join(dir, DATABASE_DIR, "memoria-2026-12-20-0412.sql.gz"),
    );
    expect(loadCopy(sql)).toEqual({ comments: 1, photos: 3, sessions: 0 });
    expect(sql).toContain("'It''s\nlovely; ''❤️'''");
    expect(sql).toContain("CREATE INDEX taken");
    // What others refer to goes in first.
    expect(sql.indexOf('INTO "photos"')).toBeLessThan(
      sql.indexOf('INTO "comments"'),
    );
  });

  it("waits a week, then keeps the earlier copy too", async () => {
    await copyDatabaseIfDue(fakeApi(), dir, log, { now: NOW });
    const later = (ms: number) =>
      copyDatabaseIfDue(fakeApi(), dir, log, { now: NOW + ms });
    await later(COPY_EVERY_MS - 1);
    expect(await copies()).toHaveLength(1);
    await later(COPY_EVERY_MS);
    expect(await copies()).toHaveLength(2);
  });

  it("leaves out rows about something deleted meanwhile", async () => {
    const api = fakeApi({
      comments: [
        { id: "c1", photo_id: "p1", body: "kept" },
        { id: "c2", photo_id: "gone", body: "left out" },
      ],
    });
    await copyDatabaseIfDue(api, dir, log, { now: NOW });
    const [name] = await copies();
    const sql = await readCopy(join(dir, DATABASE_DIR, name!));
    expect(sql).toContain("kept");
    expect(sql).not.toContain("left out");
  });

  it("only logs a failure, and leaves nothing half made", async () => {
    const api = fakeApi();
    api.databasePage = () => Promise.reject(new Error("offline"));
    await copyDatabaseIfDue(api, dir, log, { now: NOW });
    expect(lines).toEqual(["couldn't copy the database: offline; will retry"]);
    expect(await newestCopyAt(dir)).toBeNull();
  });
});
