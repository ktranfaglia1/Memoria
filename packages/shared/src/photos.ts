import { z } from "./zod.ts";

/** Uploads pause once originals waiting in the cloud inbox reach this size. */
export const INBOX_CAP_BYTES = 9 * 1024 ** 3;

/**
 * Largest file sent in one request (Workers on the free plan cap request
 * bodies at 100 MB): the limit for photos.
 */
export const MAX_PHOTO_BYTES = 75 * 1024 ** 2;

/** Largest video accepted. Videos above MAX_PHOTO_BYTES upload in parts. */
export const MAX_VIDEO_BYTES = 2 * 1024 ** 3;

/** Size of each part of a multipart upload (R2 needs at least 5 MB per part). */
export const UPLOAD_PART_BYTES = 50 * 1024 ** 2;

/** Whether a file this big must be sent in parts. */
export function needsParts(size: number): boolean {
  return size > MAX_PHOTO_BYTES;
}

/** How many parts a file of `size` bytes is sent in. */
export function partCount(size: number): number {
  return Math.max(1, Math.ceil(size / UPLOAD_PART_BYTES));
}

/** Byte range [start, end) of part `n` (1-based), or null if there is no such part. */
export function partRange(
  size: number,
  n: number,
): { start: number; end: number } | null {
  if (!Number.isInteger(n) || n < 1 || n > partCount(size)) return null;
  const start = (n - 1) * UPLOAD_PART_BYTES;
  return { start, end: Math.min(size, start + UPLOAD_PART_BYTES) };
}

/** Most files accepted in one upload request. */
export const MAX_FILES_PER_BATCH = 200;

/** Photo and video types accepted, mapped to the extension used on the home drive. */
export const PHOTO_TYPES = {
  "image/jpeg": "jpg",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/tiff": "tiff",
  "image/x-adobe-dng": "dng",
  "video/quicktime": "mov",
  "video/mp4": "mp4",
  "video/x-m4v": "m4v",
} as const;

export type PhotoType = keyof typeof PHOTO_TYPES;

export function isVideoType(type: string): boolean {
  return type.startsWith("video/");
}

/** The largest size accepted for a file of this type. */
export function maxBytesFor(type: string): number {
  return isVideoType(type) ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES;
}

export const PhotoTypeSchema = z.enum(
  Object.keys(PHOTO_TYPES) as [PhotoType, ...PhotoType[]],
);

/**
 * Where a photo is on its way to the home drive.
 * - pending: the row exists and the upload has not finished
 * - in_cloud: the original is in the R2 inbox, waiting for the PC
 * - on_drive: the PC saved it and verified its hash
 */
export const PhotoStatus = z.enum([
  "pending",
  "in_cloud",
  "on_drive",
  "importing",
]);
export type PhotoStatus = z.infer<typeof PhotoStatus>;

export const Sha256Hex = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "expected a lowercase hex SHA-256");

/** Photo ids: 16 characters of lowercase base32 (80 random bits). */
export const PhotoId = z.string().regex(/^[a-z2-7]{16}$/, "invalid photo id");

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

export function newPhotoId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let id = "";
  for (const byte of bytes) id += ID_ALPHABET[byte & 31];
  return id;
}

/**
 * Small JPEGs made in the browser and kept in R2 permanently, so the gallery
 * works while the PC is off. Re-encoding drops all EXIF data, location included.
 * - thumb: shortest edge 400 px, for the grid
 * - preview: longest edge 2048 px, for the viewer
 */
export const DERIVATIVES = {
  thumb: { shortEdge: 400, quality: 0.75, maxBytes: 512 * 1024 },
  preview: { longEdge: 2048, quality: 0.82, maxBytes: 4 * 1024 ** 2 },
} as const;
export type DerivativeKind = keyof typeof DERIVATIVES;
export const DerivativeKind = z.enum(["thumb", "preview"]);

export function derivativeKey(kind: DerivativeKind, id: string): string {
  return `${kind === "thumb" ? "thumbs" : "previews"}/${id}.jpg`;
}

/** R2 key of a photo's original while it waits in the inbox. */
/** How far a photo can be turned, clockwise. */
export const Rotation = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export type Rotation = z.infer<typeof Rotation>;

/**
 * A thumbnail's or preview's URL. Browsers keep them for a week, so a turned
 * photo gets a new URL (`?v=` its rotation) and shows at once.
 */
export function derivativeUrl(
  kind: DerivativeKind,
  id: string,
  rotation = 0,
): string {
  return `/api/photos/${id}/${kind}${rotation ? `?v=${rotation}` : ""}`;
}

export function inboxKey(id: string): string {
  return `inbox/${id}`;
}

/**
 * Path of a photo on the home drive, relative to the library folder:
 * `Photos/YYYY/YYYY-MM-DD_<id>.<ext>`. `date` is read in local time, the way
 * the photo's own "date taken" is written.
 */
export function libraryPath(date: Date, id: string, type: PhotoType): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `Photos/${year}/${year}-${month}-${day}_${id}.${PHOTO_TYPES[type]}`;
}

/** Longest path accepted inside the import folder. */
export const MAX_IMPORT_PATH = 1024;

/**
 * A path inside the home PC's import folder, as the browser reports it
 * (`webkitRelativePath`, starting with the chosen folder's name): forward
 * slashes, at least a folder and a file, no "..", no drive letters.
 */
export function isImportPath(path: string): boolean {
  const parts = path.split("/");
  return (
    path.length <= MAX_IMPORT_PATH &&
    parts.length >= 2 &&
    parts.every((part) => part !== "" && part !== "." && part !== "..") &&
    !/[\\:\0]/.test(path)
  );
}
