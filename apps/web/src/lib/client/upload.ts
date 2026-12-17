import { sha256 } from "@noble/hashes/sha2.js";
import {
  MAX_FILES_PER_BATCH,
  MAX_PHOTO_BYTES,
  MultipartPart,
  MultipartStart,
  PHOTO_TYPES,
  UploadResponse,
  isVideoType,
  maxBytesFor,
  partRange,
  type PhotoType,
  type UploadFile,
  type UploadSlot,
} from "@memoria/shared";

const EXTENSION_TYPES: Record<string, PhotoType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  heic: "image/heic",
  heif: "image/heif",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  tif: "image/tiff",
  tiff: "image/tiff",
  dng: "image/x-adobe-dng",
  mov: "video/quicktime",
  qt: "video/quicktime",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
};

/** Window event: a batch of uploads just finished. */
export const UPLOADED_EVENT = "memoria:uploaded";

/** The photo's type, from the browser or (when it doesn't know) the extension. */
export function detectType(
  name: string,
  browserType: string,
): PhotoType | null {
  if (browserType in PHOTO_TYPES) return browserType as PhotoType;
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[extension] ?? null;
}

export function unsupportedReason(file: File): string | null {
  const type = detectType(file.name, file.type);
  if (!type) return "Not a supported photo or video type";
  if (file.size === 0) return "Empty file";
  if (file.size > maxBytesFor(type)) {
    return isVideoType(type) ? "Video larger than 2 GB" : "Larger than 75 MB";
  }
  return null;
}

const toHex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Bytes read at a time when hashing a large file. */
const HASH_SLICE_BYTES = 8 * 1024 ** 2;

/**
 * The file's SHA-256. Photos are hashed in one go (fast, native); large
 * videos a slice at a time, so a phone never holds the whole file in memory.
 */
export async function sha256OfFile(file: Blob): Promise<string> {
  if (file.size <= MAX_PHOTO_BYTES) {
    return toHex(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
      ),
    );
  }
  const hash = sha256.create();
  for (let offset = 0; offset < file.size; offset += HASH_SLICE_BYTES) {
    const slice = file.slice(offset, offset + HASH_SLICE_BYTES);
    hash.update(new Uint8Array(await slice.arrayBuffer()));
  }
  return toHex(hash.digest());
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Network failures, server errors, rate limits and failed integrity checks are worth retrying. */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof HttpError)) return true;
  return (
    error.status >= 500 ||
    error.status === 408 ||
    error.status === 429 ||
    error.status === 422
  );
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Called before each retry with the error that caused it. */
  onRetry?: (error: unknown, attempt: number) => void;
  /** Errors that are retried at once without using up an attempt (at most 5 times). */
  isFree?: (error: unknown) => boolean;
}

export async function withRetry<T>(
  task: () => Promise<T>,
  {
    attempts = 4,
    baseDelayMs = 1000,
    sleep = defaultSleep,
    onRetry,
    isFree,
  }: RetryOptions = {},
): Promise<T> {
  let freeRetries = 5;
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (freeRetries > 0 && isFree?.(error)) {
        freeRetries--;
        attempt--;
        continue;
      }
      if (attempt >= attempts || !isRetryable(error)) throw error;
      onRetry?.(error, attempt);
      await sleep(baseDelayMs * 3 ** (attempt - 1));
    }
  }
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? response.statusText;
  } catch {
    return response.statusText;
  }
}

/** Step 1: ask the API which files to send. */
export async function requestSlots(files: UploadFile[]): Promise<UploadSlot[]> {
  const slots: UploadSlot[] = [];
  for (let i = 0; i < files.length; i += MAX_FILES_PER_BATCH) {
    const batch = files.slice(i, i + MAX_FILES_PER_BATCH);
    const response = await withRetry(async () => {
      const res = await fetch("/api/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: batch }),
      });
      if (!res.ok) throw new HttpError(res.status, await errorMessage(res));
      return res;
    });
    slots.push(...UploadResponse.parse(await response.json()).slots);
  }
  return slots;
}

/** Upload attempts per photo, and the wait before the 2nd (then 3x longer each time). */
export const UPLOAD_ATTEMPTS = 3;
export const UPLOAD_RETRY_BASE_MS = 2000;

/** An upload that sends no bytes for this long is abandoned and retried. */
export const STALL_MS = 30_000;

/** No bytes moved for STALL_MS. Retried like a network error. */
export class StalledError extends Error {
  readonly bytesSent: number;
  constructor(bytesSent: number) {
    super("Connection stalled");
    this.bytesSent = bytesSent;
  }
}

/** Stopped on purpose (the page came back from the background); retried at once. */
export class InterruptedError extends Error {
  constructor() {
    super("Interrupted");
  }
}

/**
 * Calls `onStall` once if `poke` isn't called for `ms`. A dead connection
 * (weak cellular signal, or a switch to Wi-Fi) often raises no error at all,
 * so without this an upload can sit at 0% indefinitely.
 */
export function stallWatchdog(ms: number, onStall: () => void) {
  let timer = setTimeout(onStall, ms);
  return {
    poke() {
      clearTimeout(timer);
      timer = setTimeout(onStall, ms);
    },
    stop() {
      clearTimeout(timer);
    },
  };
}

/** Resolves once the browser thinks it is online (at once if it already does). */
export function waitUntilOnline(): Promise<void> {
  if (navigator.onLine) return Promise.resolve();
  return new Promise((resolve) =>
    window.addEventListener("online", () => resolve(), { once: true }),
  );
}

/**
 * Step 2: send one photo's bytes. Rejects with StalledError if no bytes move
 * for STALL_MS, and with InterruptedError if `signal` aborts.
 */
export async function putPhoto(
  photoId: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  await sendBlob(`/api/uploads/${photoId}`, file, onProgress, signal);
}

/**
 * PUTs a blob with XHR (rather than fetch, for upload progress) and resolves
 * with the response text. Same stall and interrupt handling as putPhoto.
 */
function sendBlob(
  url: string,
  blob: Blob,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let bytesSent = 0;
    const fail = (error: Error) => {
      watchdog.stop();
      signal?.removeEventListener("abort", interrupt);
      xhr.abort();
      reject(error);
    };
    const watchdog = stallWatchdog(STALL_MS, () =>
      fail(new StalledError(bytesSent)),
    );
    const interrupt = () => fail(new InterruptedError());
    if (signal?.aborted) return interrupt();
    signal?.addEventListener("abort", interrupt, { once: true });
    xhr.onloadend = () => {
      watchdog.stop();
      signal?.removeEventListener("abort", interrupt);
    };

    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      watchdog.poke();
      bytesSent = event.loaded;
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    // Once every byte is sent, the server still has to store and verify it.
    xhr.upload.onload = () => watchdog.poke();
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        return resolve(xhr.responseText);
      }
      let message = xhr.statusText;
      try {
        message =
          (JSON.parse(xhr.responseText) as { error?: string }).error ?? message;
      } catch {
        // keep statusText
      }
      reject(new HttpError(xhr.status, message));
    };
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(blob);
  });
}

export interface PartsOptions {
  signal: () => AbortSignal;
  onRetry?: (error: unknown, attempt: number) => void;
  /** Waits for the connection before each part (offline handling). */
  beforePart?: () => Promise<void>;
}

/**
 * Step 2 for large videos: send the file in parts, each retried on its own,
 * then join them. A dropped connection only costs the part in flight.
 */
export async function putInParts(
  photoId: string,
  file: File,
  onProgress: (fraction: number) => void,
  { signal, onRetry, beforePart }: PartsOptions,
): Promise<void> {
  const startResponse = await withRetry(async () => {
    const response = await fetch(`/api/uploads/${photoId}/parts`, {
      method: "POST",
    });
    if (!response.ok) {
      throw new HttpError(response.status, await errorMessage(response));
    }
    return (await response.json()) as unknown;
  });
  if ((startResponse as { done?: boolean }).done) return;
  const { partCount } = MultipartStart.parse(startResponse);

  const parts: { partNumber: number; etag: string }[] = [];
  let doneBytes = 0;
  for (let n = 1; n <= partCount; n++) {
    const range = partRange(file.size, n)!;
    const blob = file.slice(range.start, range.end);
    const text = await withRetry(
      async () => {
        await beforePart?.();
        return sendBlob(
          `/api/uploads/${photoId}/parts/${n}`,
          blob,
          (fraction) =>
            onProgress((doneBytes + fraction * blob.size) / file.size),
          signal(),
        );
      },
      {
        attempts: UPLOAD_ATTEMPTS,
        baseDelayMs: UPLOAD_RETRY_BASE_MS,
        isFree: (error) => error instanceof InterruptedError,
        onRetry,
      },
    );
    const body = JSON.parse(text) as { done?: boolean };
    if (body.done) return;
    parts.push({ partNumber: n, etag: MultipartPart.parse(body).etag });
    doneBytes += blob.size;
    onProgress(doneBytes / file.size);
  }

  await withRetry(async () => {
    const response = await fetch(`/api/uploads/${photoId}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parts }),
    });
    if (!response.ok) {
      throw new HttpError(response.status, await errorMessage(response));
    }
  });
}

/**
 * Lets at most `limit` tasks run at once, across separate calls: tasks
 * queued from different batches share the same slots.
 */
export function makeLimiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((go) => waiting.push(go));
    else active++;
    try {
      return await task();
    } finally {
      // Hand the slot straight to the next task, or give it back.
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
