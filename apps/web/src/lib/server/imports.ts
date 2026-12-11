import {
  isVideoType,
  newPhotoId,
  type ImportCheckRequest,
  type ImportCheckResponse,
  type ImportFile,
  type ImportResponse,
  type ImportSlot,
  type ImportStatus,
  type QueuedImport,
  type PhotoType,
} from "@memoria/shared";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { changeAlbumPhotos, createAlbum } from "./albums.ts";
import type { Db } from "./db.ts";
import { albums, photos, users } from "./schema.ts";

/** D1 allows at most 100 bound parameters per statement. */
const IN_CHUNK = 90;

function chunks<T>(items: T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

const second = (ms: number) => Math.floor(ms / 1000);

/**
 * Which files Memoria already has, and which look like copies of photos it
 * has: same second taken and both photos (or both videos), different bytes.
 */
export async function checkImports(
  db: Db,
  files: ImportCheckRequest["files"],
): Promise<ImportCheckResponse> {
  const shas = [...new Set(files.map((f) => f.sha256))];
  const existing: ImportCheckResponse["existing"] = [];
  for (const group of chunks(shas)) {
    const rows = await db
      .select({
        sha256: photos.sha256,
        id: photos.id,
        status: photos.status,
        hasThumb: photos.hasThumb,
        hasPreview: photos.hasPreview,
        deletedAt: photos.deletedAt,
      })
      .from(photos)
      .where(inArray(photos.sha256, group))
      .all();
    for (const row of rows) {
      // An unfinished phone upload doesn't count: the import takes it over.
      if (row.status === "pending") continue;
      existing.push({
        sha256: row.sha256,
        id: row.id,
        needsPreview:
          row.deletedAt === null && !(row.hasThumb && row.hasPreview),
      });
    }
  }

  const known = new Set(existing.map((e) => e.sha256));
  const rest = files.filter((f) => !known.has(f.sha256) && f.takenAt !== null);
  const seconds = [...new Set(rest.map((f) => second(f.takenAt!)))];
  const taken = new Map<number, { sha256: string; video: boolean }[]>();
  for (const group of chunks(seconds)) {
    const rows = await db
      .select({
        sha256: photos.sha256,
        takenAt: photos.takenAt,
        contentType: photos.contentType,
      })
      .from(photos)
      .where(
        and(
          inArray(sql`${photos.takenAt} / 1000`, group),
          ne(photos.status, "pending"),
          isNull(photos.deletedAt),
        ),
      )
      .all();
    for (const row of rows) {
      const key = second(row.takenAt!);
      const list = taken.get(key) ?? [];
      list.push({ sha256: row.sha256, video: isVideoType(row.contentType) });
      taken.set(key, list);
    }
  }
  const possibleDuplicates = rest
    .filter((f) =>
      (taken.get(second(f.takenAt!)) ?? []).some(
        (row) => row.video === f.video && row.sha256 !== f.sha256,
      ),
    )
    .map((f) => f.sha256);

  return { existing, possibleDuplicates: [...new Set(possibleDuplicates)] };
}

/** Whether `userId` is someone who has signed in to Memoria. */
export async function isUser(db: Db, userId: string): Promise<boolean> {
  const row = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row !== undefined;
}

/**
 * Records a batch of imported photos as `importing` (no cloud original; the
 * home PC copies them from its import folder), credited to `creditTo`, and
 * adds every file, new or already in Memoria, to its albums, making albums
 * that don't exist yet. A phone upload of the same photo that never finished
 * is taken over.
 */
export async function createImports(
  db: Db,
  adminId: string,
  creditTo: string,
  files: ImportFile[],
  now = Date.now(),
): Promise<ImportResponse> {
  const shas = [...new Set(files.map((f) => f.sha256))];
  const findExisting = async () => {
    const found = new Map<string, { id: string; status: string }>();
    for (const group of chunks(shas)) {
      const rows = await db
        .select({ id: photos.id, sha256: photos.sha256, status: photos.status })
        .from(photos)
        .where(inArray(photos.sha256, group))
        .all();
      for (const row of rows) found.set(row.sha256, row);
    }
    return found;
  };

  const before = await findExisting();
  const firstBySha = new Map<string, ImportFile>();
  for (const file of files) {
    if (!firstBySha.has(file.sha256)) firstBySha.set(file.sha256, file);
  }

  const statements = [];
  for (const file of firstBySha.values()) {
    const row = before.get(file.sha256);
    const fields = {
      size: file.size,
      contentType: file.contentType,
      originalName: file.name,
      uploadedBy: creditTo,
      status: "importing" as const,
      originalInCloud: false,
      takenAt: file.takenAt,
      importPath: file.importPath,
      uploadedAt: now,
    };
    if (!row) {
      statements.push(
        db
          .insert(photos)
          .values({
            id: newPhotoId(),
            sha256: file.sha256,
            createdAt: now,
            ...fields,
          })
          .onConflictDoNothing({ target: photos.sha256 }),
      );
    } else if (row.status === "pending") {
      statements.push(
        db
          .update(photos)
          .set({ ...fields, multipartId: null })
          .where(and(eq(photos.id, row.id), eq(photos.status, "pending"))),
      );
    }
  }
  if (statements.length > 0) {
    await db.batch(
      statements as [(typeof statements)[number], ...typeof statements],
    );
  }

  const after = await findExisting();
  const slots: ImportSlot[] = [];
  for (const file of files) {
    const row = after.get(file.sha256);
    if (!row) continue; // Can't happen: inserted above or already there.
    const ours =
      row.status === "importing" &&
      before.get(file.sha256)?.status !== "importing" &&
      firstBySha.get(file.sha256) === file;
    slots.push({
      clientId: file.clientId,
      action: ours ? "import" : "duplicate",
      photoId: row.id,
    });
  }

  // Albums, by name; the same name used again means the same album.
  const byAlbum = new Map<string, Set<string>>();
  for (const file of files) {
    const row = after.get(file.sha256);
    if (!row) continue;
    for (const name of file.albums) {
      const ids = byAlbum.get(name) ?? new Set<string>();
      ids.add(row.id);
      byAlbum.set(name, ids);
    }
  }
  let albumsCreated = 0;
  const names = [...byAlbum.keys()];
  const albumIds = new Map<string, string>();
  for (const group of chunks(names)) {
    const rows = await db
      .select({ id: albums.id, name: albums.name })
      .from(albums)
      .where(inArray(albums.name, group))
      .orderBy(asc(albums.createdAt))
      .all();
    for (const row of rows) {
      if (!albumIds.has(row.name)) albumIds.set(row.name, row.id);
    }
  }
  for (const name of names) {
    let id = albumIds.get(name);
    if (!id) {
      id = (await createAlbum(db, adminId, name)).id;
      albumsCreated++;
    }
    await changeAlbumPhotos(db, id, adminId, "add", [...byAlbum.get(name)!]);
  }

  return { slots, albumsCreated };
}

/** How many imported photos are waiting for the home PC to copy them. */
export async function importStatus(db: Db): Promise<ImportStatus> {
  const row = await db
    .select({
      waiting: sql<number>`count(*)`,
      waitingBytes: sql<number>`coalesce(sum(${photos.size}), 0)`,
    })
    .from(photos)
    .where(and(eq(photos.status, "importing"), isNull(photos.deletedAt)))
    .get();
  return { waiting: row?.waiting ?? 0, waitingBytes: row?.waitingBytes ?? 0 };
}

/** The agent's import queue: oldest first. */
export async function importQueue(
  db: Db,
  limit = 100,
): Promise<QueuedImport[]> {
  const rows = await db
    .select()
    .from(photos)
    .where(and(eq(photos.status, "importing"), isNull(photos.deletedAt)))
    .orderBy(asc(photos.createdAt))
    .limit(limit)
    .all();
  return rows
    .filter((row) => row.importPath !== null)
    .map((row) => ({
      id: row.id,
      sha256: row.sha256,
      size: row.size,
      contentType: row.contentType as PhotoType,
      originalName: row.originalName,
      uploadedAt: row.uploadedAt ?? row.createdAt,
      importPath: row.importPath!,
      takenAt: row.takenAt,
    }));
}
