import { and, asc, count, desc, eq, ne, or, sql, type SQL } from "drizzle-orm";
import type { BadgeTone } from "../../components/Badge.tsx";
import { newYorkNow } from "../client/season.ts";
import type { RecentPhoto } from "./batches.ts";
import type { Db } from "./db.ts";
import { parseCursor, parseUserId } from "./gallery.ts";
import { photos, users } from "./schema.ts";

/**
 * Upload history, read from the photos themselves: "Your uploads" (one
 * person's, by session) and the admin's upload log (everyone's, as a table).
 * Unfinished uploads are left out (Admin → Stuck uploads), photos in Recently
 * deleted are marked, and ones removed for good are gone.
 */

const STATUSES = [
  "cloud",
  "importing",
  "home",
  "backed_up",
  "deleted",
] as const;
export type UploadStatus = (typeof STATUSES)[number];

export const UPLOAD_STATUS: Record<
  UploadStatus,
  { label: string; tone: BadgeTone }
> = {
  cloud: { label: "In Memoria", tone: "accent" },
  importing: { label: "Being saved at home", tone: "neutral" },
  home: { label: "Saved at home", tone: "ok" },
  backed_up: { label: "Backed up", tone: "ok" },
  deleted: { label: "Recently deleted", tone: "warn" },
};

/** When it arrived: the same time as Upload's "Recently added". */
const addedAt = sql<number>`coalesce(${photos.uploadedAt}, ${photos.createdAt})`;

const status = sql<UploadStatus>`CASE
  WHEN ${photos.deletedAt} IS NOT NULL THEN 'deleted'
  WHEN ${photos.status} = 'importing' THEN 'importing'
  WHEN ${photos.backedUpAt} IS NOT NULL THEN 'backed_up'
  WHEN ${photos.status} = 'on_drive' THEN 'home'
  ELSE 'cloud' END`;

const columns = {
  id: photos.id,
  name: photos.originalName,
  contentType: photos.contentType,
  size: photos.size,
  hasThumb: photos.hasThumb,
  rotation: photos.rotation,
  takenAt: photos.takenAt,
  addedAt,
  status,
  uploaderId: photos.uploadedBy,
  uploaderName: users.name,
};

export interface UploadRow extends RecentPhoto {
  name: string;
  contentType: string;
  size: number;
  hasThumb: boolean;
  takenAt: number | null;
  status: UploadStatus;
}

const toRow = (row: Omit<UploadRow, "isVideo">): UploadRow => ({
  ...row,
  isVideo: row.contentType.startsWith("video/"),
});

/** File names containing `q`. (Not LIKE: D1 refuses a long pattern.) */
const named = (q: string): SQL | undefined =>
  q ? sql`instr(lower(${photos.originalName}), lower(${q})) > 0` : undefined;

/** What was typed in a search box, tidied. */
export const parseSearch = (q: string | null): string =>
  (q ?? "").trim().slice(0, 100);

/** Where an upload opens: the viewer, or Recently deleted. */
export const uploadHref = (row: Pick<UploadRow, "id" | "status">): string =>
  row.status === "deleted" ? "/trash" : `/?photo=${row.id}`;

/** "JPEG", "HEIC", "MOV"… for a content type. */
export function typeLabel(contentType: string): string {
  if (contentType === "video/quicktime") return "MOV";
  return (contentType.split("/")[1] ?? contentType)
    .replace(/^x-(adobe-)?/, "")
    .toUpperCase();
}

/** "640 KB", "3.2 MB", "1.25 GB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// --- Your uploads ---

export const MY_UPLOADS_PAGE = 60;

/** One person's uploads, newest first. `cursor` is the last page's `next`. */
export async function myUploads(
  db: Db,
  userId: string,
  { q = "", cursor = null as string | null, limit = MY_UPLOADS_PAGE } = {},
): Promise<{ rows: UploadRow[]; next: string | null }> {
  const after = parseCursor(cursor);
  const found = await db
    .select(columns)
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        eq(photos.uploadedBy, userId),
        ne(photos.status, "pending"),
        named(q),
        after
          ? or(
              sql`${addedAt} < ${after.date}`,
              and(
                sql`${addedAt} = ${after.date}`,
                sql`${photos.id} < ${after.id}`,
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(addedAt), desc(photos.id))
    .limit(limit + 1)
    .all();
  const rows = found.slice(0, limit).map(toRow);
  const last = rows.at(-1);
  return {
    rows,
    next: found.length > limit && last ? `${last.addedAt}_${last.id}` : null,
  };
}

/** How many of one person's uploads are at each step. */
export async function myUploadCounts(
  db: Db,
  userId: string,
): Promise<Partial<Record<UploadStatus, number>>> {
  const rows = await db
    .select({ status, n: count() })
    .from(photos)
    .where(and(eq(photos.uploadedBy, userId), ne(photos.status, "pending")))
    .groupBy(status)
    .all();
  return Object.fromEntries(rows.map((row) => [row.status, row.n]));
}

// --- The admin's log ---

export const LOG_PAGE = 100;

/** Columns the log sorts by, and the way each goes on the first click. */
export const LOG_SORTS = {
  name: "asc",
  person: "asc",
  uploaded: "desc",
  taken: "desc",
  size: "desc",
  type: "asc",
  status: "asc",
} as const;
export type LogSort = keyof typeof LOG_SORTS;

export interface LogQuery {
  q: string;
  /** A user id. */
  person: string | null;
  status: UploadStatus | null;
  /** First and last day uploaded (YYYY-MM-DD, New York). */
  from: string | null;
  to: string | null;
  sort: LogSort;
  dir: "asc" | "desc";
  page: number;
}

/** A real calendar day written YYYY-MM-DD, or null. */
function parseDay(value: string | null): string | null {
  if (!value || !/^[12]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) &&
    new Date(time).toISOString().slice(0, 10) === value
    ? value
    : null;
}

/** Reads the log's address; anything that makes no sense is left out. */
export function parseLogQuery(params: URLSearchParams): LogQuery {
  const sort = params.get("sort") ?? "";
  const by = Object.hasOwn(LOG_SORTS, sort) ? (sort as LogSort) : "uploaded";
  const dir = params.get("dir");
  const page = Number(params.get("page"));
  return {
    q: parseSearch(params.get("q")),
    person: parseUserId(params.get("person")),
    status: STATUSES.find((s) => s === params.get("status")) ?? null,
    from: parseDay(params.get("from")),
    to: parseDay(params.get("to")),
    sort: by,
    dir: dir === "asc" || dir === "desc" ? dir : LOG_SORTS[by],
    page: Number.isInteger(page) && page > 0 && page < 1e6 ? page : 1,
  };
}

/** The log's address for a query, leaving out whatever is the default. */
export function logHref(query: LogQuery): string {
  const params = new URLSearchParams();
  for (const key of ["q", "person", "status", "from", "to"] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  if (query.sort !== "uploaded" || query.dir !== "desc") {
    params.set("sort", query.sort);
    params.set("dir", query.dir);
  }
  if (query.page > 1) params.set("page", String(query.page));
  const search = params.toString();
  return `/admin/uploads${search && `?${search}`}`;
}

/** Midnight in New York as `day` (YYYY-MM-DD) starts, `plus` days later. */
export function dayStart(day: string, plus = 0): number {
  const utc = Date.parse(`${day}T00:00:00Z`) + plus * 24 * 60 * 60 * 1000;
  // Four hours behind UTC in summer, five in winter.
  const summer = utc + 4 * 60 * 60 * 1000;
  return newYorkNow(new Date(summer)).hour === 0
    ? summer
    : utc + 5 * 60 * 60 * 1000;
}

const sortColumn: Record<LogSort, SQL> = {
  name: sql`${photos.originalName} COLLATE NOCASE`,
  person: sql`${users.name} COLLATE NOCASE`,
  uploaded: addedAt,
  taken: sql`${photos.takenAt}`,
  size: sql`${photos.size}`,
  type: sql`${photos.contentType}`,
  // In the order a photo goes through them, not by name.
  status: sql`CASE ${status} WHEN 'cloud' THEN 0 WHEN 'importing' THEN 1 WHEN 'home' THEN 2 WHEN 'backed_up' THEN 3 ELSE 4 END`,
};

/** One page of everyone's uploads, with what the whole search adds up to. */
export async function uploadLog(
  db: Db,
  query: LogQuery,
): Promise<{
  rows: UploadRow[];
  total: number;
  bytes: number;
  page: number;
  pages: number;
}> {
  const where = and(
    ne(photos.status, "pending"),
    named(query.q),
    query.person ? eq(photos.uploadedBy, query.person) : undefined,
    query.status ? sql`${status} = ${query.status}` : undefined,
    query.from ? sql`${addedAt} >= ${dayStart(query.from)}` : undefined,
    query.to ? sql`${addedAt} < ${dayStart(query.to, 1)}` : undefined,
  );
  const sums = await db
    .select({
      total: count(),
      bytes: sql<number>`coalesce(sum(${photos.size}), 0)`,
    })
    .from(photos)
    .where(where)
    .get();
  const total = sums?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / LOG_PAGE));
  const page = Math.min(query.page, pages);
  const column = sortColumn[query.sort];
  const rows = await db
    .select(columns)
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(where)
    .orderBy(
      // Photos with no date taken go last either way.
      ...(query.sort === "taken" ? [sql`${photos.takenAt} IS NULL`] : []),
      query.dir === "asc" ? asc(column) : desc(column),
      desc(addedAt),
      desc(photos.id),
    )
    .limit(LOG_PAGE)
    .offset((page - 1) * LOG_PAGE)
    .all();
  return { rows: rows.map(toRow), total, bytes: sums?.bytes ?? 0, page, pages };
}
