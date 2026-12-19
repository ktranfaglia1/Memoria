import { inboxKey } from "@memoria/shared";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { DATABASE_COPY_KEY } from "./database-copy.ts";
import type { Db } from "./db.ts";
import {
  agentRuns,
  agentTokens,
  albums,
  appMeta,
  backups,
  allowedEmails,
  clientEvents,
  comments,
  favorites,
  photos,
  sessions,
  users,
} from "./schema.ts";

export type Role = "admin" | "member";

export async function roleOf(db: Db, email: string): Promise<Role | null> {
  const row = await db
    .select({ role: allowedEmails.role })
    .from(allowedEmails)
    .where(eq(allowedEmails.email, email.toLowerCase()))
    .get();
  return row?.role ?? null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A "No preview" problem is fixed once its photo has its preview pictures (an
 * admin remade them) or is no longer in the library. Needs photos left-joined
 * on the event's photo.
 */
const fixedSince = sql<number>`(${clientEvents.kind} = 'preview_failed' and ${clientEvents.photoId} is not null and (${photos.id} is null or ${photos.deletedAt} is not null or (${photos.hasPreview} = 1 and ${photos.hasThumb} = 1)))`;

/** The most upload problems and stuck uploads the admin page lists; their
 * counts cover all of them. */
export const PROBLEMS_LISTED = 25;
export const PENDING_LISTED = 50;

/** Everything the admin page shows, in one round of queries. */
export async function adminOverview(db: Db, now = Date.now()) {
  const [
    storage,
    agents,
    runs,
    problemCounts,
    problems,
    pending,
    people,
    backupRuns,
    databaseCopy,
    library,
  ] = await Promise.all([
    db
      .select({
        inCloud: sql<number>`count(*) filter (where ${photos.originalInCloud} = 1)`,
        inCloudBytes: sql<number>`coalesce(sum(${photos.size}) filter (where ${photos.originalInCloud} = 1), 0)`,
        waiting: sql<number>`count(*) filter (where ${photos.status} = 'in_cloud')`,
        onDrive: sql<number>`count(*) filter (where ${photos.status} = 'on_drive')`,
        onDriveBytes: sql<number>`coalesce(sum(${photos.size}) filter (where ${photos.status} = 'on_drive'), 0)`,
        withPreview: sql<number>`count(*) filter (where ${photos.hasPreview} = 1 and ${photos.hasThumb} = 1)`,
        backedUp: sql<number>`count(*) filter (where ${photos.backedUpAt} is not null)`,
        awaitingBackup: sql<number>`count(*) filter (where ${photos.status} = 'on_drive' and ${photos.backedUpAt} is null)`,
        missingPreview: sql<number>`count(*) filter (where ${photos.status} != 'pending' and ${photos.deletedAt} is null and (${photos.hasPreview} = 0 or ${photos.hasThumb} = 0))`,
        // All of them: the list below stops at PENDING_SHOWN.
        pending: sql<number>`count(*) filter (where ${photos.status} = 'pending')`,
      })
      .from(photos)
      .get(),
    db
      .select({
        id: agentTokens.id,
        name: agentTokens.name,
        lastSeenAt: agentTokens.lastSeenAt,
        revokedAt: agentTokens.revokedAt,
      })
      .from(agentTokens)
      .orderBy(desc(agentTokens.lastSeenAt))
      .all(),
    db
      .select()
      .from(agentRuns)
      .orderBy(desc(agentRuns.finishedAt))
      .limit(10)
      .all(),
    db
      .select({ kind: clientEvents.kind, n: count() })
      .from(clientEvents)
      .leftJoin(photos, eq(photos.id, clientEvents.photoId))
      .where(
        and(
          gt(clientEvents.receivedAt, now - 30 * DAY_MS),
          sql`not ${fixedSince}`,
        ),
      )
      .groupBy(clientEvents.kind)
      .all(),
    db
      .select({
        id: clientEvents.id,
        kind: clientEvents.kind,
        photoId: clientEvents.photoId,
        message: clientEvents.message,
        detail: clientEvents.detail,
        userAgent: clientEvents.userAgent,
        occurredAt: clientEvents.occurredAt,
        person: users.name,
        fixed: fixedSince,
        // Whether the photo can be opened: never finished uploading (or gone
        // for good), in Recently deleted, or in the library.
        photoState: sql<
          "live" | "deleted" | null
        >`case when ${photos.id} is null or ${photos.status} = 'pending' then null when ${photos.deletedAt} is not null then 'deleted' else 'live' end`,
      })
      .from(clientEvents)
      .leftJoin(users, eq(users.id, clientEvents.userId))
      .leftJoin(photos, eq(photos.id, clientEvents.photoId))
      // The same 30 days as the counts above.
      .where(gt(clientEvents.receivedAt, now - 30 * DAY_MS))
      .orderBy(desc(clientEvents.occurredAt))
      .limit(PROBLEMS_LISTED)
      .all(),
    db
      .select({
        id: photos.id,
        originalName: photos.originalName,
        size: photos.size,
        createdAt: photos.createdAt,
        person: users.name,
      })
      .from(photos)
      .leftJoin(users, eq(users.id, photos.uploadedBy))
      .where(eq(photos.status, "pending"))
      .orderBy(desc(photos.createdAt))
      .limit(PENDING_LISTED)
      .all(),
    db
      .select({
        email: allowedEmails.email,
        role: allowedEmails.role,
        name: users.name,
        joinedAt: users.createdAt,
        // Sessions are refreshed at most once a day, so this is to the day.
        lastSeenAt: sql<
          number | null
        >`(select max(${sessions.updatedAt}) from ${sessions} where ${sessions.userId} = ${users.id})`,
        uploads: sql<number>`(select count(*) from ${photos} where ${photos.uploadedBy} = ${users.id} and ${photos.status} != 'pending' and ${photos.deletedAt} is null)`,
      })
      .from(allowedEmails)
      .leftJoin(
        users,
        sql`${users.email} = ${allowedEmails.email} collate nocase`,
      )
      .orderBy(allowedEmails.createdAt)
      .all(),
    db.select().from(backups).orderBy(desc(backups.finishedAt)).limit(8).all(),
    db
      .select({ at: appMeta.value })
      .from(appMeta)
      .where(eq(appMeta.key, DATABASE_COPY_KEY))
      .get(),
    // The library in numbers: what's in it, not counting deleted photos.
    db
      .select({
        photos: sql<number>`count(*) filter (where ${photos.contentType} not like 'video/%')`,
        videos: sql<number>`count(*) filter (where ${photos.contentType} like 'video/%')`,
        albums: sql<number>`(select count(*) from ${albums})`,
        favorites: sql<number>`(select count(distinct ${favorites.photoId}) from ${favorites} join ${photos} p on p.id = ${favorites.photoId} where p.deleted_at is null)`,
        comments: sql<number>`(select count(*) from ${comments} join ${photos} p on p.id = ${comments.photoId} where p.deleted_at is null)`,
      })
      .from(photos)
      .where(and(sql`${photos.status} != 'pending'`, isNull(photos.deletedAt)))
      .get(),
  ]);

  return {
    storage: {
      inCloud: storage?.inCloud ?? 0,
      inCloudBytes: storage?.inCloudBytes ?? 0,
      waiting: storage?.waiting ?? 0,
      onDrive: storage?.onDrive ?? 0,
      onDriveBytes: storage?.onDriveBytes ?? 0,
      withPreview: storage?.withPreview ?? 0,
      missingPreview: storage?.missingPreview ?? 0,
      backedUp: storage?.backedUp ?? 0,
      awaitingBackup: storage?.awaitingBackup ?? 0,
      pending: storage?.pending ?? 0,
    },
    library: {
      photos: library?.photos ?? 0,
      videos: library?.videos ?? 0,
      albums: library?.albums ?? 0,
      favorites: library?.favorites ?? 0,
      comments: library?.comments ?? 0,
    },
    backups: backupRuns,
    databaseCopyAt: databaseCopy ? Number(databaseCopy.at) : null,
    agents,
    runs: runs.map((run) => ({
      ...run,
      failures: parseJson<{ photoId: string; message: string }[]>(
        run.failures,
        [],
      ),
    })),
    problemCounts: Object.fromEntries(
      problemCounts.map((row) => [row.kind, row.n]),
    ) as Record<string, number>,
    problems: problems.map((row) => ({
      ...row,
      fixed: Boolean(row.fixed),
      detail: parseJson<Record<string, unknown>>(row.detail, {}),
    })),
    pending,
    people: people.map((p) => ({ ...p, uploads: p.uploads ?? 0 })),
  };
}

function parseJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** Removes a reservation that never received its bytes. */
export async function clearPending(
  db: Db,
  bucket: R2Bucket,
  id: string,
): Promise<void> {
  await bucket.delete(inboxKey(id));
  await db
    .delete(photos)
    .where(and(eq(photos.id, id), eq(photos.status, "pending")));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function allowEmail(
  db: Db,
  email: string,
  role: Role,
): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!EMAIL.test(normalized) || normalized.length > 254) {
    return "That doesn't look like an email address.";
  }
  await db
    .insert(allowedEmails)
    .values({ email: normalized, role, createdAt: Date.now() })
    .onConflictDoUpdate({ target: allowedEmails.email, set: { role } });
  return null;
}

/**
 * Takes away an email's access: removes it from the allowlist and signs it
 * out everywhere. Refuses to remove the last admin.
 */
export async function revokeEmail(
  db: Db,
  email: string,
): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  const role = await roleOf(db, normalized);
  if (!role) return null;
  if (role === "admin") {
    const admins = await db
      .select({ n: count() })
      .from(allowedEmails)
      .where(eq(allowedEmails.role, "admin"))
      .get();
    if ((admins?.n ?? 0) <= 1) return "You can't remove the last admin.";
  }
  const user = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.email} = ${normalized} collate nocase`)
    .get();
  await db.batch([
    db.delete(allowedEmails).where(eq(allowedEmails.email, normalized)),
    ...(user ? [db.delete(sessions).where(eq(sessions.userId, user.id))] : []),
  ]);
  return null;
}

/** Makes someone an admin or a member. Refuses to leave no admin. */
export async function setRole(
  db: Db,
  email: string,
  role: Role,
): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  const current = await roleOf(db, normalized);
  if (!current) return "That person isn't on the list any more.";
  if (current === role) return null;
  if (current === "admin") {
    const admins = await db
      .select({ n: count() })
      .from(allowedEmails)
      .where(eq(allowedEmails.role, "admin"))
      .get();
    if ((admins?.n ?? 0) <= 1) return "Memoria needs at least one admin.";
  }
  await db
    .update(allowedEmails)
    .set({ role })
    .where(eq(allowedEmails.email, normalized));
  return null;
}

/** Stops a home PC key from working. The PC needs a new key to sync again. */
export async function revokeAgentKey(db: Db, id: string, now = Date.now()) {
  await db
    .update(agentTokens)
    .set({ revokedAt: now })
    .where(and(eq(agentTokens.id, id), isNull(agentTokens.revokedAt)));
}
