import {
  MAX_FILES_PER_BATCH,
  MAX_PHOTO_BYTES,
  PHOTO_TYPES,
  UploadResponse,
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
};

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
  if (!detectType(file.name, file.type)) return "Not a supported photo type";
  if (file.size === 0) return "Empty file";
  if (file.size > MAX_PHOTO_BYTES) return "Larger than 75 MB";
  return null;
}

export async function sha256OfFile(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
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
 * Step 2: send one photo's bytes. XHR rather than fetch, for upload progress.
 * Rejects with StalledError if no bytes move for STALL_MS, and with
 * InterruptedError if `signal` aborts.
 */
export function putPhoto(
  photoId: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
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

    xhr.open("PUT", `/api/uploads/${photoId}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      watchdog.poke();
      bytesSent = event.loaded;
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    // Once every byte is sent, the server still has to store and verify it.
    xhr.upload.onload = () => watchdog.poke();
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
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
    xhr.send(file);
  });
}

/** Runs tasks with at most `limit` in flight. */
export async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lanes = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) await worker(items[next++]!);
    },
  );
  await Promise.all(lanes);
}
