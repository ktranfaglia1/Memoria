import { DERIVATIVES, type DerivativeKind } from "@memoria/shared";
import exifr from "exifr";
import { HttpError, withRetry } from "./upload.ts";

/** The photo's EXIF "date taken" (ms since epoch), or null. */
export async function readTakenAt(file: Blob): Promise<number | null> {
  try {
    const tags = (await exifr.parse(file, {
      pick: ["DateTimeOriginal", "CreateDate"],
    })) as { DateTimeOriginal?: unknown; CreateDate?: unknown } | undefined;
    const date = tags?.DateTimeOriginal ?? tags?.CreateDate;
    return date instanceof Date && !Number.isNaN(date.getTime())
      ? date.getTime()
      : null;
  } catch {
    return null;
  }
}

/** Target size for an image of `width` x `height`; never enlarges. */
export function fitSize(
  width: number,
  height: number,
  kind: DerivativeKind,
): { width: number; height: number } {
  const scale =
    kind === "thumb"
      ? DERIVATIVES.thumb.shortEdge / Math.min(width, height)
      : DERIVATIVES.preview.longEdge / Math.max(width, height);
  const s = Math.min(1, scale);
  return {
    width: Math.max(1, Math.round(width * s)),
    height: Math.max(1, Math.round(height * s)),
  };
}

export interface Derivatives {
  thumb: Blob;
  preview: Blob;
  /** The preview's size, upright (EXIF orientation applied). */
  width: number;
  height: number;
}

// Decoding a full-size photo takes a lot of memory on a phone: one at a time.
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

/**
 * Draws the photo at thumbnail and preview size and encodes both as JPEG.
 * Browsers apply the EXIF orientation when drawing, and the new JPEGs carry
 * no EXIF data (so no location). Fails if this browser can't decode the
 * format (for example HEIC outside Safari).
 */
export function makeDerivatives(file: Blob): Promise<Derivatives> {
  return oneAtATime(async () => {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const { naturalWidth: w, naturalHeight: h } = image;
      if (!w || !h) throw new Error("Couldn't read the image size");

      const previewSize = fitSize(w, h, "preview");
      const preview = await encode(image, previewSize, "preview");
      const thumb = await encode(image, fitSize(w, h, "thumb"), "thumb");
      return { thumb, preview, ...previewSize };
    } finally {
      URL.revokeObjectURL(url);
    }
  });
}

async function encode(
  image: HTMLImageElement,
  size: { width: number; height: number },
  kind: DerivativeKind,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", DERIVATIVES[kind].quality),
    );
    if (!blob) throw new Error("Couldn't encode the image");
    return blob;
  } finally {
    // Safari keeps canvas memory until the canvas shrinks.
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function putDerivative(
  photoId: string,
  kind: DerivativeKind,
  blob: Blob,
  query = "",
): Promise<void> {
  await withRetry(
    async () => {
      const response = await fetch(`/api/photos/${photoId}/${kind}${query}`, {
        method: "PUT",
        headers: { "Content-Type": "image/jpeg" },
        body: blob,
      });
      if (!response.ok)
        throw new HttpError(response.status, response.statusText);
    },
    { attempts: 3, baseDelayMs: 2000 },
  );
}

/** Makes and uploads a photo's thumbnail and preview. */
export async function addDerivatives(
  photoId: string,
  file: Blob,
): Promise<void> {
  const { thumb, preview, width, height } = await makeDerivatives(file);
  await putDerivative(photoId, "preview", preview, `?w=${width}&h=${height}`);
  await putDerivative(photoId, "thumb", thumb);
}
