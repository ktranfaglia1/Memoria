import {
  inboxKey,
  type BackupCandidate,
  type BackupReport,
  type BackupReportResponse,
} from "@memoria/shared";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { backups, photos } from "./schema.ts";

/** D1 allows 100 bound parameters per statement. */
const CHUNK = 90;

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

/** Photos on the library drive that no backup holds yet. */
export async function backupCandidates(db: Db): Promise<BackupCandidate[]> {
  const rows = await db
    .select({
      id: photos.id,
      sha256: photos.sha256,
      size: photos.size,
      drivePath: photos.drivePath,
    })
    .from(photos)
    .where(
      and(
        eq(photos.status, "on_drive"),
        isNull(photos.backedUpAt),
        isNotNull(photos.drivePath),
      ),
    )
    .limit(20_000)
    .all();
  return rows.map((row) => ({ ...row, drivePath: row.drivePath! }));
}

/** A few random backed-up photos, for a test restore. */
export async function backupSample(
  db: Db,
  n: number,
): Promise<BackupCandidate[]> {
  const rows = await db
    .select({
      id: photos.id,
      sha256: photos.sha256,
      size: photos.size,
      drivePath: photos.drivePath,
    })
    .from(photos)
    .where(and(isNotNull(photos.backedUpAt), isNotNull(photos.drivePath)))
    .orderBy(sql`random()`)
    .limit(n)
    .all();
  return rows.map((row) => ({ ...row, drivePath: row.drivePath! }));
}

/**
 * Records a backup or test restore. After a successful backup, the photos it
 * confirmed are marked backed up and their cloud originals are deleted: from
 * then on the original lives on the library drive and in the backup. A photo
 * still missing its thumbnail or preview keeps its cloud original (they are
 * made from it); a later backup removes it once they exist.
 */
export async function recordBackup(
  db: Db,
  bucket: R2Bucket,
  tokenId: string,
  report: BackupReport,
  now = Date.now(),
): Promise<BackupReportResponse> {
  const ok = report.kind === "backup" && !report.error && report.snapshotId;
  let backedUp = 0;
  let cloudOriginalsDeleted = 0;

  if (ok) {
    for (const ids of chunks([...new Set(report.photoIds)])) {
      const result = await db
        .update(photos)
        .set({ backedUpAt: now })
        .where(
          and(
            inArray(photos.id, ids),
            eq(photos.status, "on_drive"),
            isNull(photos.backedUpAt),
          ),
        );
      backedUp += result.meta.changes;
    }

    // Every backed-up photo whose original is still in the cloud inbox and
    // no longer needed there for making its thumbnail and preview.
    const inCloud = await db
      .select({ id: photos.id })
      .from(photos)
      .where(
        and(
          isNotNull(photos.backedUpAt),
          eq(photos.originalInCloud, true),
          eq(photos.hasThumb, true),
          eq(photos.hasPreview, true),
        ),
      )
      .all();
    for (const group of chunks(inCloud.map((row) => row.id))) {
      await bucket.delete(group.map(inboxKey));
      const result = await db
        .update(photos)
        .set({ originalInCloud: false })
        .where(inArray(photos.id, group));
      cloudOriginalsDeleted += result.meta.changes;
    }
  }

  await db.insert(backups).values({
    tokenId,
    kind: report.kind,
    snapshotId: report.snapshotId,
    startedAt: Math.min(report.startedAt, now),
    finishedAt: Math.min(report.finishedAt, now),
    photoCount: report.kind === "backup" ? backedUp : report.photoIds.length,
    error: report.error,
    receivedAt: now,
  });
  return { backedUp, cloudOriginalsDeleted };
}
