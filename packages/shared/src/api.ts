import { z } from "./zod.ts";
import {
  MAX_FILES_PER_BATCH,
  MAX_VIDEO_BYTES,
  PhotoId,
  PhotoTypeSchema,
  Rotation,
  Sha256Hex,
  isImportPath,
  maxBytesFor,
} from "./photos.ts";

// ── Uploads (browser → API) ──────────────────────────────────────────────

export const UploadFile = z
  .object({
    /** Chosen by the browser so it can match results to files. */
    clientId: z.string().min(1).max(64),
    sha256: Sha256Hex,
    size: z.int().positive().max(MAX_VIDEO_BYTES),
    contentType: PhotoTypeSchema,
    name: z.string().min(1).max(255),
    /** "Date taken" (EXIF, or a video's creation time), read in the browser (ms since epoch). */
    takenAt: z.int().nullable().optional(),
  })
  .refine((file) => file.size <= maxBytesFor(file.contentType), {
    message: "File is too large for its type",
    path: ["size"],
  });
export type UploadFile = z.infer<typeof UploadFile>;

/** Starting a multipart upload: how to split the file. */
export const MultipartStart = z.object({
  partSize: z.int().positive(),
  partCount: z.int().positive(),
});
export type MultipartStart = z.infer<typeof MultipartStart>;

export const MultipartPart = z.object({ etag: z.string().min(1) });
export type MultipartPart = z.infer<typeof MultipartPart>;

export const MultipartComplete = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.int().positive(),
        etag: z.string().min(1).max(200),
      }),
    )
    .min(1)
    .max(10_000),
});
export type MultipartComplete = z.infer<typeof MultipartComplete>;

export const UploadRequest = z.object({
  files: z.array(UploadFile).min(1).max(MAX_FILES_PER_BATCH),
});
export type UploadRequest = z.infer<typeof UploadRequest>;

/**
 * What to do with each file:
 * - upload: send the bytes with `PUT /api/uploads/<photoId>`
 * - duplicate: the library already has this photo; skip it
 * - inbox_full: the cloud inbox is full until the next backup on the home PC
 */
export const UploadSlot = z.discriminatedUnion("action", [
  z.object({
    clientId: z.string(),
    action: z.literal("upload"),
    photoId: PhotoId,
  }),
  z.object({ clientId: z.string(), action: z.literal("duplicate") }),
  z.object({ clientId: z.string(), action: z.literal("inbox_full") }),
]);
export type UploadSlot = z.infer<typeof UploadSlot>;

export const UploadResponse = z.object({ slots: z.array(UploadSlot) });
export type UploadResponse = z.infer<typeof UploadResponse>;

// ── Imports (Admin → Import, on the home PC) ─────────────────────────────

/** Files sent per import request. */
export const MAX_IMPORT_BATCH = 200;
/** Files asked about per check request. */
export const MAX_IMPORT_CHECK = 500;

export const ImportCheckRequest = z.object({
  files: z
    .array(
      z.object({
        sha256: Sha256Hex,
        takenAt: z.int().nullable(),
        video: z.boolean(),
      }),
    )
    .min(1)
    .max(MAX_IMPORT_CHECK),
});
export type ImportCheckRequest = z.infer<typeof ImportCheckRequest>;

/**
 * - existing: already in Memoria (by SHA-256), and whether it still needs its
 *   thumbnail and preview (an import that stopped partway).
 * - possibleDuplicates: not byte-identical, but a photo (or video) taken in
 *   the same second is already in Memoria; recompressed copies look like this.
 */
export const ImportCheckResponse = z.object({
  existing: z.array(
    z.object({ sha256: Sha256Hex, id: PhotoId, needsPreview: z.boolean() }),
  ),
  possibleDuplicates: z.array(Sha256Hex),
});
export type ImportCheckResponse = z.infer<typeof ImportCheckResponse>;

export const ImportFile = z
  .object({
    clientId: z.string().min(1).max(64),
    sha256: Sha256Hex,
    size: z.int().positive().max(MAX_VIDEO_BYTES),
    contentType: PhotoTypeSchema,
    name: z.string().min(1).max(255),
    takenAt: z.int().nullable(),
    /** Where the file is, starting with the chosen folder's name. */
    importPath: z.string().refine(isImportPath, "invalid import path"),
    /** Albums to add it to (made if they don't exist yet). */
    albums: z.array(z.string().trim().min(1).max(80)).max(10),
  })
  .refine((file) => file.size <= maxBytesFor(file.contentType), {
    message: "File is too large for its type",
    path: ["size"],
  });
export type ImportFile = z.infer<typeof ImportFile>;

export const ImportRequest = z.object({
  files: z.array(ImportFile).min(1).max(MAX_IMPORT_BATCH),
  /** Whose photos they are (default: whoever imports them). */
  creditTo: z.string().min(1).max(64).optional(),
});
export type ImportRequest = z.infer<typeof ImportRequest>;

/**
 * - import: recorded; make its thumbnail and preview, the home PC copies it
 * - duplicate: already in Memoria (still added to the file's albums)
 */
export const ImportSlot = z.object({
  clientId: z.string(),
  action: z.enum(["import", "duplicate"]),
  photoId: PhotoId,
});
export type ImportSlot = z.infer<typeof ImportSlot>;

export const ImportResponse = z.object({
  slots: z.array(ImportSlot),
  albumsCreated: z.int().min(0),
});
export type ImportResponse = z.infer<typeof ImportResponse>;

export const ImportStatus = z.object({
  /** Recorded, waiting for the home PC to copy them. */
  waiting: z.int().min(0),
  waitingBytes: z.int().min(0),
});
export type ImportStatus = z.infer<typeof ImportStatus>;

/** Turning a photo: its new rotation, after its thumbnail and preview were replaced. */
export const RotationRequest = z.object({ rotation: Rotation });
export type RotationRequest = z.infer<typeof RotationRequest>;

// ── Slideshow ───────────────────────────────────────────────────────────

/** Photos in one slideshow, at most. */
export const MAX_SLIDES = 5000;

export const Slide = z.object({
  id: PhotoId,
  /** Date taken, else when it was added (ms since epoch). */
  date: z.int(),
  video: z.boolean(),
  /** Videos: the original is in the cloud, so it can play. */
  inCloud: z.boolean(),
  rotation: z.int(),
});
export type Slide = z.infer<typeof Slide>;

export const SlideshowResponse = z.object({ slides: z.array(Slide) });
export type SlideshowResponse = z.infer<typeof SlideshowResponse>;

// ── Gallery (browser → API) ──────────────────────────────────────────────

export const GalleryPhoto = z.object({
  id: PhotoId,
  /** Date taken, or the upload date when the photo has none (ms since epoch). */
  date: z.int(),
  dateIsTaken: z.boolean(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  hasThumb: z.boolean(),
  hasPreview: z.boolean(),
  /** The original can be viewed and downloaded from the cloud. */
  originalInCloud: z.boolean(),
  onDrive: z.boolean(),
  /** Imported, and the home PC hasn't copied it from its import folder yet. */
  importing: z.boolean(),
  contentType: z.string(),
  originalName: z.string(),
  uploadedBy: z.string().nullable(),
  /** A favorite: the family shares them (in the demo, each guest's own). */
  favorite: z.boolean(),
  commentCount: z.int(),
  /** Uploaded by the signed-in person (they may delete it). */
  mine: z.boolean(),
  /** Videos: length in milliseconds, once known. */
  durationMs: z.int().nullable(),
  /** Turned clockwise in Memoria (its thumbnail and preview already are). */
  rotation: z.int(),
  /** Its date was corrected in Memoria. */
  dateFixed: z.boolean(),
});
export type GalleryPhoto = z.infer<typeof GalleryPhoto>;

export const GalleryPage = z.object({
  photos: z.array(GalleryPhoto),
  /** Pass as `?cursor=` for the next (older) page; null at the end. */
  nextCursor: z.string().nullable(),
});
export type GalleryPage = z.infer<typeof GalleryPage>;

/** Photo ids looked up or changed in one request, at most. */
export const MAX_STATUS_IDS = 50;
export const MAX_SELECTED_IDS = 500;

/** Every photo a view holds, for Select all: just what Select needs to know. */
export const Selectable = z.object({
  id: PhotoId,
  mine: z.boolean(),
  favorite: z.boolean(),
  date: z.int(),
  contentType: z.string(),
});
export type Selectable = z.infer<typeof Selectable>;
export const SelectableList = z.object({ photos: z.array(Selectable) });

/** Where some photos have got to, for a page that has been open a while. */
export const PhotoStatuses = z.object({ photos: z.array(GalleryPhoto) });

export const FavoritesRequest = z.object({
  photoIds: z.array(PhotoId).min(1).max(MAX_SELECTED_IDS),
  favorite: z.boolean(),
});
export type FavoritesRequest = z.infer<typeof FavoritesRequest>;

/** Correcting when photos were taken. */
export const DatesRequest = z.object({
  photoIds: z.array(PhotoId).min(1).max(MAX_SELECTED_IDS),
  change: z.discriminatedUnion("to", [
    /** All of them were taken then (ms). */
    z.object({ to: z.literal("date"), takenAt: z.int() }),
    /** Each moves by this many ms, keeping the time between them. */
    z.object({ to: z.literal("shift"), by: z.int() }),
    /** Back to what each file says. */
    z.object({ to: z.literal("file") }),
  ]),
});
export type DatesRequest = z.infer<typeof DatesRequest>;

export const DatesResponse = z.object({
  changed: z.int(),
  /** Added by someone else, so left alone. */
  notAllowed: z.int(),
});
export type DatesResponse = z.infer<typeof DatesResponse>;

/** The line under the Photos heading, and the years for the scrubber. */
export const GallerySummary = z.object({
  summary: z.string().nullable(),
  years: z.array(z.int()),
});
export type GallerySummary = z.infer<typeof GallerySummary>;

/**
 * A gallery cursor that starts at the newest photo before `time` (ms), for
 * jumping to a year: pass the first millisecond of the following year. The
 * id part sorts above every photo id, so photos at `time - 1` are included.
 */
export function cursorBefore(time: number): string {
  return `${time - 1}_zzzzzzzzzzzzzzzz`;
}

// ── Albums (browser → API) ───────────────────────────────────────────────

export const AlbumName = z.string().trim().min(1).max(80);

export const Album = z.object({
  id: PhotoId,
  name: z.string(),
  /** Photos and videos together. */
  photoCount: z.int(),
  videoCount: z.int(),
  /** The chosen cover, else the album's newest photo with a thumbnail. */
  coverPhotoId: PhotoId.nullable(),
  /** The cover's rotation, for its image URL. */
  coverRotation: z.int(),
  updatedAt: z.int(),
  /** In the demo, one of the sample albums, which guests can't change. */
  sample: z.boolean(),
});
export type Album = z.infer<typeof Album>;

export const AlbumList = z.object({ albums: z.array(Album) });
export type AlbumList = z.infer<typeof AlbumList>;

export const CreateAlbumRequest = z.object({ name: AlbumName });
export const UpdateAlbumRequest = z
  .object({ name: AlbumName, coverPhotoId: PhotoId.nullable() })
  .partial();
export const AlbumPhotosRequest = z.object({
  action: z.enum(["add", "remove"]),
  photoIds: z.array(PhotoId).min(1).max(500),
});
export type AlbumPhotosRequest = z.infer<typeof AlbumPhotosRequest>;

// ── Comments (browser → API) ─────────────────────────────────────────────

export const COMMENT_MAX_LENGTH = 1000;

export const CommentBody = z.string().trim().min(1).max(COMMENT_MAX_LENGTH);

export const CreateCommentRequest = z.object({ body: CommentBody });
export type CreateCommentRequest = z.infer<typeof CreateCommentRequest>;

export const PhotoComment = z.object({
  id: PhotoId,
  body: z.string(),
  author: z.string().nullable(),
  createdAt: z.int(),
  /** Written by the signed-in person. */
  mine: z.boolean(),
  /** The signed-in person may delete it (their own, or they're an admin). */
  canDelete: z.boolean(),
});
export type PhotoComment = z.infer<typeof PhotoComment>;

/** A comment someone hasn't seen yet, for the Photos page. */
export interface NewComment {
  id: string;
  photoId: string;
  body: string;
  author: string | null;
  createdAt: number;
  hasThumb: boolean;
  rotation: number;
}

/** Comments up to this time (ms) have been seen. */
export const CommentsSeenRequest = z.object({ upTo: z.int().positive() });

export const CommentList = z.object({ comments: z.array(PhotoComment) });
export type CommentList = z.infer<typeof CommentList>;

// ── Recently deleted (browser → API, agent) ──────────────────────────────

/** Days a deleted photo can be restored before it's removed for good. */
export const TRASH_DAYS = 30;

export const TrashRequest = z.object({
  /** trash: delete; restore: put back; purge: remove for good now (admins). */
  action: z.enum(["trash", "restore", "purge"]),
  photoIds: z.array(PhotoId).min(1).max(500),
});
export type TrashRequest = z.infer<typeof TrashRequest>;

export const TrashResponse = z.object({
  changed: z.int(),
  /** Photos someone else uploaded, which only they or an admin can delete. */
  notAllowed: z.int(),
});
export type TrashResponse = z.infer<typeof TrashResponse>;

export const TrashedPhoto = z.object({
  id: PhotoId,
  contentType: z.string(),
  originalName: z.string(),
  hasThumb: z.boolean(),
  rotation: z.int(),
  deletedAt: z.int(),
  deletedBy: z.string().nullable(),
  /** When it will be removed for good. */
  purgeAt: z.int(),
});
export type TrashedPhoto = z.infer<typeof TrashedPhoto>;

/** Originals on the home drive whose photo was removed for good. */
export const AgentRemovalsResponse = z.object({
  removals: z.array(z.object({ photoId: PhotoId, drivePath: z.string() })),
});
export type AgentRemovalsResponse = z.infer<typeof AgentRemovalsResponse>;

export const ConfirmRemovalsRequest = z.object({
  photoIds: z.array(PhotoId).min(1).max(500),
});
export type ConfirmRemovalsRequest = z.infer<typeof ConfirmRemovalsRequest>;

// ── Problem reports (browser → API) ──────────────────────────────────────

/**
 * Something that went wrong (or nearly did) in the browser, reported
 * automatically so it can be diagnosed later without asking anyone.
 * - upload_stalled: an attempt made no progress and was restarted
 * - upload_recovered: a photo uploaded after at least one failed attempt
 * - upload_failed: every attempt failed; the photo was not uploaded
 * - slots_failed: the upload couldn't start (step 1 failed)
 * - preview_failed: the photo uploaded, but its thumbnail or preview didn't
 */
export const ClientEventKind = z.enum([
  "upload_stalled",
  "upload_recovered",
  "upload_failed",
  "slots_failed",
  "preview_failed",
]);
export type ClientEventKind = z.infer<typeof ClientEventKind>;

export const ClientEvent = z.object({
  kind: ClientEventKind,
  photoId: PhotoId.nullable(),
  message: z.string().max(500),
  /** When it happened on the device (ms since epoch); reports can arrive later. */
  at: z.int().positive(),
  attempt: z.int().min(0).max(100).optional(),
  bytesSent: z.int().min(0).optional(),
  fileSize: z.int().min(0).optional(),
  contentType: z.string().max(100).optional(),
  online: z.boolean().optional(),
});
export type ClientEvent = z.infer<typeof ClientEvent>;

export const MAX_CLIENT_EVENTS = 50;

export const ClientEventsRequest = z.object({
  events: z.array(ClientEvent).min(1).max(MAX_CLIENT_EVENTS),
});
export type ClientEventsRequest = z.infer<typeof ClientEventsRequest>;

// ── Sync agent (home PC → API) ───────────────────────────────────────────

export const QueuedPhoto = z.object({
  id: PhotoId,
  sha256: Sha256Hex,
  size: z.int().positive(),
  contentType: PhotoTypeSchema,
  originalName: z.string(),
  /** When the upload finished (ms since epoch); the fallback "date taken". */
  uploadedAt: z.int(),
});
export type QueuedPhoto = z.infer<typeof QueuedPhoto>;

export const AgentQueueResponse = z.object({ photos: z.array(QueuedPhoto) });
export type AgentQueueResponse = z.infer<typeof AgentQueueResponse>;

/** A photo to copy from the import folder into the library. */
export const QueuedImport = QueuedPhoto.extend({
  importPath: z.string().refine(isImportPath),
  /** From the photo, or Google's or Apple's export details, read when it was imported. */
  takenAt: z.int().nullable(),
});
export type QueuedImport = z.infer<typeof QueuedImport>;

export const AgentImportsResponse = z.object({
  photos: z.array(QueuedImport),
});
export type AgentImportsResponse = z.infer<typeof AgentImportsResponse>;

export const ArchivedRequest = z.object({
  sha256: Sha256Hex,
  /** Relative to the library folder, e.g. Photos/2026/2026-11-27_<id>.heic */
  drivePath: z
    .string()
    .regex(/^Photos\/\d{4}\/\d{4}-\d{2}-\d{2}_[a-z2-7]{16}\.[a-z0-9]+$/),
  /** From the photo's EXIF data, when it has one (ms since epoch). */
  takenAt: z.int().nullable(),
});
export type ArchivedRequest = z.infer<typeof ArchivedRequest>;

/** What the agent sends after each run, so problems on the PC show on the admin page. */
export const AgentRunReport = z.object({
  startedAt: z.int().positive(),
  finishedAt: z.int().positive(),
  saved: z.int().min(0),
  failed: z.int().min(0),
  /** Why the whole run failed (e.g. offline), or null. */
  error: z.string().max(1000).nullable(),
  /** Photos that failed, with the reason. */
  failures: z
    .array(z.object({ photoId: PhotoId, message: z.string().max(500) }))
    .max(50),
  /** When the PC's newest copy of the database was made (an older agent doesn't say). */
  databaseCopyAt: z.int().positive().nullish(),
});
export type AgentRunReport = z.infer<typeof AgentRunReport>;

// ── A copy of the database (API → home PC) ──────────────────────────────

/** What the database is made of, as its own CREATE statements. */
export const DatabaseSchema = z.object({
  tables: z.array(
    z.object({
      name: z.string().min(1),
      sql: z.string().min(1),
      /** False for tables whose rows stay out of the copy (sign-in sessions). */
      copied: z.boolean(),
    }),
  ),
  /** Indexes and the like, made after the rows are in. */
  others: z.array(z.string().min(1)),
});
export type DatabaseSchema = z.infer<typeof DatabaseSchema>;

/** Some of a table's rows; `next` asks for the ones after them. */
export const DatabasePage = z.object({
  rows: z.array(
    z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
  ),
  next: z.int().nullable(),
});
export type DatabasePage = z.infer<typeof DatabasePage>;

// ── Backups (home PC → API) ──────────────────────────────────────────────

/** A photo saved on the library drive that no backup holds yet. */
export const BackupCandidate = z.object({
  id: PhotoId,
  sha256: Sha256Hex,
  size: z.int().positive(),
  drivePath: z.string(),
});
export type BackupCandidate = z.infer<typeof BackupCandidate>;

export const BackupCandidatesResponse = z.object({
  photos: z.array(BackupCandidate),
});
export type BackupCandidatesResponse = z.infer<typeof BackupCandidatesResponse>;

/**
 * The result of a backup run or a test restore. For a backup, `photoIds`
 * lists photos confirmed inside the snapshot; their cloud originals are then
 * deleted. For a test restore, it lists the photos restored and matched.
 */
export const BackupReport = z.object({
  kind: z.enum(["backup", "verify"]),
  snapshotId: z
    .string()
    .regex(/^[0-9a-f]{8,64}$/)
    .nullable(),
  startedAt: z.int().positive(),
  finishedAt: z.int().positive(),
  photoIds: z.array(PhotoId).max(20_000),
  error: z.string().max(1000).nullable(),
});
export type BackupReport = z.infer<typeof BackupReport>;

export const BackupReportResponse = z.object({
  backedUp: z.int(),
  cloudOriginalsDeleted: z.int(),
});
export type BackupReportResponse = z.infer<typeof BackupReportResponse>;

export const ApiError = z.object({ error: z.string() });
export type ApiError = z.infer<typeof ApiError>;
