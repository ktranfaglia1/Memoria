import { and, asc, count, desc, eq, ne, sql, type SQL } from "drizzle-orm";
import type { BadgeTone } from "../../components/Badge.tsx";
import { newYorkNow } from "../client/season.ts";
import type { RecentPhoto } from "./batches.ts";
import type { Db } from "./db.ts";
import { parseUserId } from "./gallery.ts";
import { photos, users } from "./schema.ts";

/**
 * Upload history, read from the photos themselves: "Your uploads" (one
 * person's) and the admin's upload log (everyone's), as the same table.
 * Unfinished uploads are left out (Admin → Stuck uploads), photos in Recently
 * deleted are marked, and permanently removed ones are gone.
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
  { label: string; tone: BadgeTone; meaning: string }
> = {
  cloud: {
    label: "Waiting for home PC",
    tone: "warn",
    meaning: "Safe in the cloud. The home PC saves it next time it's on.",
  },
  importing: {
    label: "Being imported",
    tone: "neutral",
    meaning: "The home PC is copying it from its import folder.",
  },
  home: {
    label: "Saved on home PC",
    tone: "accent",
    meaning: "On the home PC's drive, waiting for the next backup.",
  },
  backed_up: {
    label: "Backed up",
    tone: "ok",
    meaning: "On the home PC and copied to the backup drive.",
  },
  deleted: {
    label: "Recently deleted",
    tone: "neutral",
    meaning: "Can be restored for 30 days after it was deleted.",
  },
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

export const LOG_KINDS = { photo: "Photos", video: "Videos" } as const;

/** The two pages that show the log: one person's own, and everyone's. */
export type LogPage = "/uploads" | "/admin/uploads";

export interface LogQuery {
  q: string;
  kind: keyof typeof LOG_KINDS | null;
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
  const kind = params.get("kind");
  let from = parseDay(params.get("from"));
  let to = parseDay(params.get("to"));
  // The wrong way round: what was meant is clear.
  if (from && to && from > to) [from, to] = [to, from];
  return {
    q: parseSearch(params.get("q")),
    kind: kind === "photo" || kind === "video" ? kind : null,
    person: parseUserId(params.get("person")),
    status: STATUSES.find((s) => s === params.get("status")) ?? null,
    from,
    to,
    sort: by,
    dir: dir === "asc" || dir === "desc" ? dir : LOG_SORTS[by],
    page: Number.isInteger(page) && page > 0 && page < 1e6 ? page : 1,
  };
}

/** The log's address for a query, leaving out whatever is the default. */
export function logHref(
  query: LogQuery,
  page: LogPage | "/api/uploads/log" = "/admin/uploads",
): string {
  const params = new URLSearchParams();
  for (const key of ["q", "kind", "person", "status", "from", "to"] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  if (query.sort !== "uploaded" || query.dir !== "desc") {
    params.set("sort", query.sort);
    params.set("dir", query.dir);
  }
  if (query.page > 1) params.set("page", String(query.page));
  const search = params.toString();
  return `${page}${search && `?${search}`}`;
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

/** Uploads a search finds; with `ownerId`, only ever that person's. */
function found(query: LogQuery, ownerId: string | null): SQL | undefined {
  const person = ownerId ?? query.person;
  return and(
    ne(photos.status, "pending"),
    named(query.q),
    person ? eq(photos.uploadedBy, person) : undefined,
    query.kind
      ? sql`(${photos.contentType} LIKE 'video/%') = ${query.kind === "video" ? 1 : 0}`
      : undefined,
    query.from ? sql`${addedAt} >= ${dayStart(query.from)}` : undefined,
    query.to ? sql`${addedAt} < ${dayStart(query.to, 1)}` : undefined,
  );
}

const sortedRows = (
  db: Db,
  query: LogQuery,
  ownerId: string | null,
  limit: number,
  offset: number,
) => {
  const column = sortColumn[query.sort];
  return db
    .select(columns)
    .from(photos)
    .leftJoin(users, eq(users.id, photos.uploadedBy))
    .where(
      and(
        found(query, ownerId),
        query.status ? sql`${status} = ${query.status}` : undefined,
      ),
    )
    .orderBy(
      // Photos with no date taken go last either way.
      ...(query.sort === "taken" ? [sql`${photos.takenAt} IS NULL`] : []),
      query.dir === "asc" ? asc(column) : desc(column),
      desc(addedAt),
      desc(photos.id),
    )
    .limit(limit)
    .offset(offset)
    .all();
};

export interface UploadLog {
  rows: UploadRow[];
  /** What the whole search adds up to, not just this page. */
  total: number;
  bytes: number;
  /** How many it finds at each status, whichever is chosen. */
  counts: Partial<Record<UploadStatus, number>>;
  page: number;
  pages: number;
}

/** One page of the log. `ownerId`: only this person's uploads. */
export async function uploadLog(
  db: Db,
  query: LogQuery,
  ownerId: string | null,
): Promise<UploadLog> {
  const sums = await db
    .select({
      status,
      n: count(),
      bytes: sql<number>`coalesce(sum(${photos.size}), 0)`,
    })
    .from(photos)
    .where(found(query, ownerId))
    .groupBy(status)
    .all();
  const chosen = sums.filter((s) => !query.status || s.status === query.status);
  const total = chosen.reduce((sum, s) => sum + s.n, 0);
  const pages = Math.max(1, Math.ceil(total / LOG_PAGE));
  const page = Math.min(query.page, pages);
  const rows = await sortedRows(
    db,
    query,
    ownerId,
    LOG_PAGE,
    (page - 1) * LOG_PAGE,
  );
  return {
    rows: rows.map(toRow),
    total,
    bytes: chosen.reduce((sum, s) => sum + s.bytes, 0),
    counts: Object.fromEntries(sums.map((s) => [s.status, s.n])),
    page,
    pages,
  };
}

/** Most rows in one spreadsheet. */
const CSV_ROWS = 20_000;

/** Everything a search finds, as a spreadsheet (CSV) with New York times. */
export async function uploadLogCsv(
  db: Db,
  query: LogQuery,
  ownerId: string | null,
): Promise<string> {
  const rows = await sortedRows(db, query, ownerId, CSV_ROWS, 0);
  const everyone = ownerId === null;
  return toCsv([
    [
      "File",
      ...(everyone ? ["Person"] : []),
      "Uploaded",
      "Taken",
      "Size (bytes)",
      "Type",
      "Status",
    ],
    ...rows.map((row) => [
      row.name,
      ...(everyone ? [row.uploaderName ?? ""] : []),
      csvTime.format(row.addedAt).replace(",", ""),
      row.takenAt === null ? "" : csvTime.format(row.takenAt).replace(",", ""),
      String(row.size),
      typeLabel(row.contentType),
      UPLOAD_STATUS[row.status].label,
    ]),
  ]);
}

/** "2026-12-16 15:04", which spreadsheets read as a date. */
const csvTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/New_York",
});

/**
 * CSV text. A cell that a spreadsheet would run as a formula (a file can be
 * named anything) gets a leading apostrophe, which makes it plain text.
 */
export function toCsv(rows: string[][]): string {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  // The mark at the start tells Excel it's UTF-8.
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
