import type { PcStatus } from "@memoria/shared";
import type { adminOverview } from "./admin.ts";
import { DEMO_FAMILY, demoFamilyEmail } from "./demo-family.ts";

/**
 * Made-up data for the demo's Admin page and home-PC pill. Nothing here is
 * read from anywhere: it's built from the clock alone, so times stay recent
 * ("4 min ago") without reflecting any real PC, backup or person. The types
 * are the real page's, so the sample keeps up with it.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MB = 1024 ** 2;

export type AdminOverview = Awaited<ReturnType<typeof adminOverview>>;

/** The demo's home PC: on, with everything saved. */
export function samplePc(now: number): PcStatus {
  return {
    online: true,
    syncing: false,
    since: now - 2 * HOUR - 13 * MIN,
    waiting: 0,
  };
}

export function sampleOverview(now: number): AdminOverview {
  const token = "sample-family-pc";
  const run = (
    id: number,
    ago: number,
    saved: number,
    failures: { photoId: string; message: string }[] = [],
  ) => ({
    id,
    tokenId: token,
    startedAt: now - ago - 40_000,
    finishedAt: now - ago,
    saved,
    failed: failures.length,
    error: null,
    failures,
    receivedAt: now - ago,
  });
  const [clio, apollo, mnemosyne, thalia] = DEMO_FAMILY;
  const iPhone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
  const android =
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

  return {
    storage: {
      inCloud: 14,
      inCloudBytes: 61 * MB,
      waiting: 0,
      onDrive: 1842,
      onDriveBytes: 9_870 * MB,
      withPreview: 1856,
      missingPreview: 0,
      backedUp: 1830,
      awaitingBackup: 12,
      pending: 0,
    },
    backups: [
      {
        id: 2,
        tokenId: token,
        kind: "backup",
        snapshotId: "sample",
        startedAt: now - 3 * DAY - 6 * MIN,
        finishedAt: now - 3 * DAY,
        photoCount: 214,
        error: null,
        receivedAt: now - 3 * DAY,
      },
      {
        id: 1,
        tokenId: token,
        kind: "verify",
        snapshotId: "sample",
        startedAt: now - 9 * DAY - 4 * MIN,
        finishedAt: now - 9 * DAY,
        photoCount: 50,
        error: null,
        receivedAt: now - 9 * DAY,
      },
    ],
    library: {
      photos: 1812,
      videos: 44,
      albums: 9,
      favorites: 63,
      comments: 118,
    },
    databaseCopyAt: now - 4 * DAY,
    agents: [
      {
        id: token,
        name: "Family PC",
        lastSeenAt: now - 4 * MIN,
        revokedAt: null,
      },
    ],
    runs: [
      run(9, 4 * MIN, 3),
      run(8, 34 * MIN, 0),
      run(7, 64 * MIN, 0),
      run(6, 94 * MIN, 0),
      run(5, 5 * HOUR, 12),
      run(4, 26 * HOUR, 0),
      run(3, 2 * DAY, 7, [
        {
          photoId: "samplephoto1043",
          // Shown in plain words: network trouble; the next sync saved it.
          message: "fetch failed: read ECONNRESET",
        },
      ]),
      run(2, 2 * DAY + 30 * MIN, 1),
    ],
    problemCounts: { upload_stalled: 2, upload_recovered: 2 },
    problems: [
      {
        id: 4,
        kind: "upload_recovered",
        photoId: null,
        fixed: false,
        photoState: null,
        message: "Finished after a retry",
        detail: { attempt: 2, fileSize: 48 * MB },
        userAgent: iPhone,
        occurredAt: now - 3 * DAY,
        person: mnemosyne,
      },
      {
        id: 3,
        kind: "upload_stalled",
        photoId: null,
        fixed: false,
        photoState: null,
        message: "No progress for 60 seconds",
        detail: {
          attempt: 1,
          bytesSent: 31 * MB,
          fileSize: 48 * MB,
          online: false,
        },
        userAgent: iPhone,
        occurredAt: now - 3 * DAY - 2 * MIN,
        person: mnemosyne,
      },
      {
        id: 2,
        kind: "upload_recovered",
        photoId: null,
        fixed: false,
        photoState: null,
        message: "Finished after a retry",
        detail: { attempt: 2, fileSize: 6 * MB },
        userAgent: android,
        occurredAt: now - 11 * DAY,
        person: thalia,
      },
      {
        id: 1,
        kind: "upload_stalled",
        photoId: null,
        fixed: false,
        photoState: null,
        message: "No progress for 60 seconds",
        detail: { attempt: 1, bytesSent: 2 * MB, fileSize: 6 * MB },
        userAgent: android,
        occurredAt: now - 11 * DAY - MIN,
        person: thalia,
      },
    ],
    pending: [],
    people: [
      { name: clio, role: "admin", days: 120, seen: 0, uploads: 824 },
      { name: apollo, role: "admin", days: 118, seen: 2, uploads: 391 },
      { name: mnemosyne, role: "member", days: 96, seen: 0, uploads: 507 },
      { name: thalia, role: "member", days: 41, seen: 6, uploads: 134 },
    ].map((p) => ({
      email: demoFamilyEmail(p.name),
      role: p.role as "admin" | "member",
      name: p.name,
      joinedAt: new Date(now - p.days * DAY),
      lastSeenAt: now - p.seen * DAY - 3 * HOUR,
      uploads: p.uploads,
    })),
  };
}
