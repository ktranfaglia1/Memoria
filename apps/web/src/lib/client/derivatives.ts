import {
  DERIVATIVES,
  isVideoType,
  readVideoCreatedAt,
  type DerivativeKind,
} from "@memoria/shared";
import exifr from "exifr";
import { stripJpegMetadata } from "./jpeg.ts";
import { HttpError, withRetry } from "./upload.ts";

/**
 * When the photo was taken (EXIF), or the video recorded (its header), in
 * ms since epoch; null if the file doesn't say.
 */
export async function readTakenAt(
  file: Blob,
  contentType = file.type,
): Promise<number | null> {
  if (isVideoType(contentType)) {
    return readVideoCreatedAt(
      async (offset, length) =>
        new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
      file.size,
    );
  }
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
  /** Videos: length in ms. */
  durationMs?: number;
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
 * no EXIF data (so no location). HEIC photos that this browser can't draw
 * (anything but Safari) are decoded with a WebAssembly copy of libheif,
 * loaded only then; other formats it can't decode (DNG or TIFF outside
 * Safari, for example) fail, and the admin page can make them later.
 */
export function makeDerivatives(
  file: Blob,
  contentType = file.type,
): Promise<Derivatives> {
  return withDecoded(file, contentType, drawBoth);
}

/**
 * A photo for the public demo (Admin → Demo): the derivatives plus an
 * original no larger than `originalEdge` on its long side. All three are
 * new JPEGs, so they carry none of the photo's EXIF (no location, camera or
 * names), and the block Safari writes itself is removed: the server refuses
 * any.
 */
export function makeDemoImages(
  file: Blob,
  originalEdge: number,
  contentType = file.type,
): Promise<Derivatives & { original: Blob }> {
  return withDecoded(file, contentType, async (source, w, h) => {
    const s = Math.min(1, originalEdge / Math.max(w, h));
    const original = await encode(
      source,
      {
        width: Math.max(1, Math.round(w * s)),
        height: Math.max(1, Math.round(h * s)),
      },
      "preview",
      0.88,
    );
    const both = await drawBoth(source, w, h);
    return {
      ...both,
      original: await withoutMetadata(original),
      preview: await withoutMetadata(both.preview),
      thumb: await withoutMetadata(both.thumb),
    };
  });
}

const withoutMetadata = async (jpeg: Blob) =>
  new Blob([stripJpegMetadata(new Uint8Array(await jpeg.arrayBuffer()))], {
    type: "image/jpeg",
  });

/** Decodes the photo (one at a time) and hands it to `draw`. */
function withDecoded<T>(
  file: Blob,
  contentType: string,
  draw: (source: CanvasImageSource, w: number, h: number) => Promise<T>,
): Promise<T> {
  return oneAtATime(async () => {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch (error) {
        if (!isHeif(contentType)) throw error;
        return await withHeif(file, draw);
      }
      return await draw(image, image.naturalWidth, image.naturalHeight);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
}

const isHeif = (type: string) => type === "image/heic" || type === "image/heif";

async function withHeif<T>(
  file: Blob,
  draw: (source: CanvasImageSource, w: number, h: number) => Promise<T>,
): Promise<T> {
  // Keeps the 3 MB decoder out of the server bundle; it only runs in browsers.
  if (import.meta.env.SSR) throw new Error("No HEIC decoder on the server");
  // The build that never makes code from text, which the site's security
  // policy forbids (astro.config.mjs).
  const { heicTo } = await import("heic-to/csp");
  const bitmap = await heicTo({ blob: file, type: "bitmap" });
  try {
    return await draw(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

async function drawBoth(
  source: CanvasImageSource,
  w: number,
  h: number,
): Promise<Derivatives> {
  if (!w || !h) throw new Error("Couldn't read the image size");
  const previewSize = fitSize(w, h, "preview");
  const preview = await encode(source, previewSize, "preview");
  const thumb = await encode(source, fitSize(w, h, "thumb"), "thumb");
  return { thumb, preview, ...previewSize };
}

/** Waits for one of a media element's events, failing on "error" or after `ms`. */
function once(
  element: HTMLMediaElement,
  event: string,
  ms = 20_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error(`Timed out (${event})`)), ms);
    const done = (error?: Error) => {
      clearTimeout(timer);
      element.removeEventListener(event, ok);
      element.removeEventListener("error", fail);
      if (error) reject(error);
      else resolve();
    };
    const ok = () => done();
    const fail = () => done(new Error("This browser can't read the video"));
    element.addEventListener(event, ok, { once: true });
    element.addEventListener("error", fail, { once: true });
  });
}

/** Resolves to whether `promise` finished well within `ms`. */
const within = (promise: Promise<unknown>, ms: number): Promise<boolean> =>
  Promise.race([
    promise.then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms)),
  ]);

const pageVisible = () =>
  new Promise<void>((resolve) => {
    if (!document.hidden) return resolve();
    const check = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", check);
      resolve();
    };
    document.addEventListener("visibilitychange", check);
  });

/** How long to wait for a frame to play, or for a jump to finish. */
const FRAME_MS = 6_000;

/**
 * Plays the video, silently, until its first frame shows. iPhones often load
 * no frames of a video that has never played, and then jumping to one never
 * finishes. False if playing isn't allowed (Low Power Mode) or takes too long.
 */
async function playToFirstFrame(video: HTMLVideoElement): Promise<boolean> {
  // Nothing is drawn while the page is hidden; a jump still works there.
  if (document.hidden) return false;
  const shown = new Promise<void>((resolve) => {
    if ("requestVideoFrameCallback" in video)
      video.requestVideoFrameCallback(() => resolve());
    else
      (video as HTMLVideoElement).addEventListener(
        "timeupdate",
        () => resolve(),
        { once: true },
      );
  });
  const playing = await within(
    video.play().then(() => shown),
    FRAME_MS,
  );
  video.pause();
  return playing;
}

/** What the video draws right now: nothing at all, only black, or a picture. */
function drawn(video: HTMLVideoElement): "nothing" | "black" | "picture" {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const context = canvas.getContext("2d");
  if (!context) return "nothing";
  context.drawImage(video, 0, 0, 16, 16);
  const { data } = context.getImageData(0, 0, 16, 16);
  let result: "nothing" | "black" = "nothing";
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! + data[i + 1]! + data[i + 2]! > 24) return "picture";
    if (data[i + 3]! > 0) result = "black";
  }
  return result;
}

/**
 * A frame from early in the video (half a second in, past any black first
 * frame) at thumbnail and preview size, plus its length. Fails where the
 * browser can't decode the video (HEVC outside Safari, for example).
 */
export function makeVideoDerivatives(file: Blob): Promise<Derivatives> {
  return oneAtATime(async () => {
    try {
      return await drawVideo(file);
    } catch {
      // Once more with the page in front: a phone that was locked, or showing
      // another app, stops loading videos.
      await pageVisible();
      return drawVideo(file);
    }
  });
}

async function drawVideo(file: Blob): Promise<Derivatives> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  // On the page, though too small and faint to see: Safari may not draw a
  // video that isn't.
  video.setAttribute("aria-hidden", "true");
  video.style.cssText =
    "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none";
  document.body.appendChild(video);
  try {
    const metadata = once(video, "loadedmetadata");
    video.src = url;
    video.load();
    await metadata;
    const { videoWidth: w, videoHeight: h, duration } = video;
    if (!w || !h) throw new Error("Couldn't read the video size");

    const played = await playToFirstFrame(video);
    const seek = once(video, "seeked", FRAME_MS);
    video.currentTime = Number.isFinite(duration)
      ? Math.min(0.5, duration / 2)
      : 0;
    const jumped = await within(seek, played ? 2_500 : FRAME_MS);
    // Without the jump, the frame it played to will do.
    if (!played && !jumped)
      throw new Error("The video neither played nor jumped to a frame");
    // Safari can say the frame is ready a little before it can be drawn.
    for (let i = 0; i < 4 && drawn(video) !== "picture"; i++)
      await new Promise((resolve) => setTimeout(resolve, 250));
    if (drawn(video) === "nothing")
      throw new Error("The video's frame came out empty");

    const previewSize = fitSize(w, h, "preview");
    const preview = await encode(video, previewSize, "preview");
    const thumb = await encode(video, fitSize(w, h, "thumb"), "thumb");
    return {
      thumb,
      preview,
      ...previewSize,
      durationMs: Number.isFinite(duration)
        ? Math.round(duration * 1000)
        : undefined,
    };
  } finally {
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  }
}

export async function encode(
  image: CanvasImageSource,
  size: { width: number; height: number },
  kind: DerivativeKind,
  quality: number = DERIVATIVES[kind].quality,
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
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob) throw new Error("Couldn't encode the image");
    return blob;
  } finally {
    // Safari keeps canvas memory until the canvas shrinks.
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function putDerivative(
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

/**
 * Makes and uploads a photo's (or video's) thumbnail and preview. Returns the
 * thumbnail.
 */
export async function addDerivatives(
  photoId: string,
  file: Blob,
  contentType = file.type,
): Promise<Blob> {
  const { thumb, preview, width, height, durationMs } = isVideoType(contentType)
    ? await makeVideoDerivatives(file)
    : await makeDerivatives(file, contentType);
  const query = new URLSearchParams({ w: String(width), h: String(height) });
  if (durationMs !== undefined) query.set("d", String(durationMs));
  await putDerivative(photoId, "preview", preview, `?${query}`);
  await putDerivative(photoId, "thumb", thumb);
  return thumb;
}
