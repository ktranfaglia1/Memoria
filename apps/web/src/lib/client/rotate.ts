import {
  derivativeUrl,
  type GalleryPhoto,
  type Rotation,
} from "@memoria/shared";
import { encode, fitSize, putDerivative } from "./derivatives.ts";
import { HttpError } from "./upload.ts";

/** The rotation after turning this many quarters clockwise. */
export function turnedBy(rotation: number, quarters: number): Rotation {
  return ((((rotation + quarters * 90) % 360) + 360) % 360) as Rotation;
}

/** The size of an image after turning it this many quarters. */
export function turnedSize(
  size: { width: number; height: number },
  quarters: number,
) {
  return quarters % 2 === 0
    ? { width: size.width, height: size.height }
    : { width: size.height, height: size.width };
}

/**
 * How much to scale an image turned on its side so it fits its box again,
 * having fitted it before the turn.
 */
export function sidewaysFit(
  image: { width: number; height: number },
  box: { width: number; height: number },
): number {
  const { width: w, height: h } = image;
  if (!w || !h || !box.width || !box.height) return 1;
  const before = Math.min(box.width / w, box.height / h);
  return Math.min(box.width / h, box.height / w) / before;
}

export interface Turned {
  rotation: Rotation;
  width: number;
  height: number;
}

type Turnable = Pick<GalleryPhoto, "id" | "rotation">;

/**
 * Saves a photo turned clockwise in Memoria: its preview is drawn turned, the
 * thumbnail is made from that, both replace the old ones, and then the new
 * rotation is saved (which changes their URLs, so every device shows the new
 * ones). The original is never changed.
 */
async function saveTurned(photo: Turnable, quarters: number): Promise<Turned> {
  const response = await fetch(
    derivativeUrl("preview", photo.id, photo.rotation),
  );
  if (!response.ok) throw new HttpError(response.status, response.statusText);
  const bitmap = await createImageBitmap(await response.blob());
  const size = turnedSize(bitmap, quarters);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.translate(size.width / 2, size.height / 2);
    context.rotate((quarters * Math.PI) / 2);
    context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);

    const [preview, thumb] = await Promise.all([
      encode(canvas, size, "preview"),
      encode(canvas, fitSize(size.width, size.height, "thumb"), "thumb"),
    ]);
    const query = new URLSearchParams({
      w: String(size.width),
      h: String(size.height),
    });
    await Promise.all([
      putDerivative(photo.id, "preview", preview, `?${query}`),
      putDerivative(photo.id, "thumb", thumb),
    ]);
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }

  const rotation = turnedBy(photo.rotation, quarters);
  const saved = await fetch(`/api/photos/${photo.id}/rotation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rotation }),
  });
  if (!saved.ok) throw new HttpError(saved.status, saved.statusText);
  return { rotation, ...size };
}

/** Taps this close together are saved as one turn. */
const SETTLE_MS = 450;

interface Waiting {
  photo: Turnable;
  /** Quarters shown but not yet saved. */
  quarters: number;
  saving: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onSaved: (turned: Turned) => void;
  onFailed: (quarters: number) => void;
}
const waiting = new Map<string, Waiting>();

/** Quarters a photo has been turned that aren't saved yet. */
export function unsavedTurns(photoId: string): number {
  return waiting.get(photoId)?.quarters ?? 0;
}

/**
 * Saves one more quarter turn in the background, so the viewer can show it
 * at once. One save at a time per photo; more taps meanwhile go in the next.
 */
export function queueTurn(
  photo: Turnable,
  callbacks: Pick<Waiting, "onSaved" | "onFailed">,
) {
  const entry: Waiting = waiting.get(photo.id) ?? {
    photo: { id: photo.id, rotation: photo.rotation },
    quarters: 0,
    saving: false,
    ...callbacks,
  };
  waiting.set(photo.id, entry);
  Object.assign(entry, callbacks);
  entry.quarters += 1;
  clearTimeout(entry.timer);
  if (!entry.saving)
    entry.timer = setTimeout(() => void save(entry), SETTLE_MS);
}

async function save(entry: Waiting) {
  const quarters = entry.quarters;
  entry.saving = true;
  try {
    // All the way round again: nothing to save.
    if (quarters % 4 !== 0) {
      const turned = await saveTurned(entry.photo, quarters % 4);
      entry.photo = { ...entry.photo, rotation: turned.rotation };
      entry.onSaved(turned);
    }
    entry.quarters -= quarters;
  } catch {
    entry.onFailed(entry.quarters);
    entry.quarters = 0;
  }
  entry.saving = false;
  if (entry.quarters > 0) void save(entry);
  else waiting.delete(entry.photo.id);
}
