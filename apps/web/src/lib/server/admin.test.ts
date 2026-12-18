import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { beforeEach, describe, expect, it } from "vitest";
import { adminOverview, revokeAgentKey, roleOf, setRole } from "./admin.ts";
import type { Db } from "./db.ts";

// The admin queries run on an in-memory SQLite database built from the real
// migrations, which is close enough to D1 for these.
const MIGRATIONS = new URL("../../../migrations/", import.meta.url);
let sqlite: DatabaseSync;
let db: Db;

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) {
    if (file.endsWith(".sql")) {
      sqlite.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
    }
  }
  db = drizzle(async (sql, params, method) => {
    const statement = sqlite.prepare(sql);
    if (method === "run") {
      statement.run(...(params as never[]));
      return { rows: [] };
    }
    statement.setReturnArrays(true);
    const rows = statement.all(
      ...(params as never[]),
    ) as unknown as unknown[][];
    return { rows: method === "get" ? (rows[0] as never) : rows };
  }) as unknown as Db;
});

const now = Date.now();
const DAY = 24 * 60 * 60 * 1000;

function person(id: string, role: "admin" | "member", seenAgo?: number) {
  const email = `${id}@example.com`;
  sqlite.exec(
    `insert into allowed_emails (email, role, created_at) values ('${email}', '${role}', 0);
     insert into users (id, name, email, email_verified, created_at, updated_at)
       values ('${id}', '${id}', '${email}', 1, 0, 0);`,
  );
  if (seenAgo !== undefined) {
    sqlite.exec(
      `insert into sessions (id, token, user_id, expires_at, created_at, updated_at)
         values ('s-${id}', 't-${id}', '${id}', ${now + DAY}, 0, ${now - seenAgo});`,
    );
  }
  return email;
}

function photo(id: string, by: string, type = "image/jpeg", deleted = false) {
  sqlite.exec(
    `insert into photos (id, sha256, original_name, content_type, size, status, uploaded_by, created_at, deleted_at)
       values ('${id}', 'h-${id}', '${id}', '${type}', 1, 'on_drive', '${by}', 0, ${deleted ? now : "null"});`,
  );
}

describe("setRole", () => {
  it("makes a member an admin and back", async () => {
    person("a", "admin");
    const b = person("b", "member");
    expect(await setRole(db, b, "admin")).toBeNull();
    expect(await roleOf(db, b)).toBe("admin");
    expect(await setRole(db, b, "member")).toBeNull();
    expect(await roleOf(db, b)).toBe("member");
  });

  it("keeps at least one admin", async () => {
    const a = person("a", "admin");
    expect(await setRole(db, a, "member")).toMatch(/at least one admin/);
    expect(await roleOf(db, a)).toBe("admin");
  });

  it("refuses someone who isn't on the list", async () => {
    expect(await setRole(db, "nobody@example.com", "admin")).toMatch(
      /isn't on the list/,
    );
  });
});

describe("revokeAgentKey", () => {
  it("revokes once and keeps the first time", async () => {
    sqlite.exec(
      `insert into agent_tokens (id, name, token_hash, created_at) values ('k', 'PC', 'x', 0)`,
    );
    await revokeAgentKey(db, "k", 100);
    await revokeAgentKey(db, "k", 200);
    const row = sqlite
      .prepare("select revoked_at from agent_tokens where id = 'k'")
      .get() as { revoked_at: number };
    expect(row.revoked_at).toBe(100);
  });
});

describe("adminOverview", () => {
  it("counts the library, and each person's items and last visit", async () => {
    person("a", "admin", 2 * DAY);
    person("b", "member");
    photo("p1", "a");
    photo("p2", "a", "video/mp4");
    photo("p3", "b");
    photo("p4", "b", "image/jpeg", true);
    sqlite.exec(
      `insert into favorites (user_id, photo_id, created_at) values ('a', 'p1', 0), ('b', 'p1', 0), ('a', 'p4', 0);
       insert into comments (photo_id, user_id, body, created_at) values ('p1', 'a', 'hi', 0), ('p4', 'a', 'gone', 0);
       insert into albums (id, name, created_by, created_at, updated_at) values ('al', 'Trip', 'a', 0, 0);`,
    );
    const o = await adminOverview(db, now);
    expect(o.library).toEqual({
      photos: 2,
      videos: 1,
      albums: 1,
      favorites: 1,
      comments: 1,
    });
    const byName = Object.fromEntries(o.people.map((p) => [p.name, p]));
    expect(byName.a).toMatchObject({ uploads: 2, lastSeenAt: now - 2 * DAY });
    expect(byName.b).toMatchObject({ uploads: 1, lastSeenAt: null });
  });

  it("stops counting a No preview problem once the preview is made", async () => {
    person("a", "admin");
    photo("fixed", "a");
    photo("still", "a");
    sqlite.exec(
      `update photos set has_preview = 1, has_thumb = 1 where id = 'fixed';
       insert into client_events (user_id, kind, photo_id, message, occurred_at, received_at)
         values ('a', 'preview_failed', 'fixed', 'm', ${now}, ${now}),
                ('a', 'preview_failed', 'still', 'm', ${now}, ${now});`,
    );
    const o = await adminOverview(db, now);
    expect(o.problemCounts).toEqual({ preview_failed: 1 });
    expect(o.problems.map((p) => [p.photoId, p.fixed])).toEqual(
      expect.arrayContaining([
        ["fixed", true],
        ["still", false],
      ]),
    );
  });
});
