import {
  derivativeUrl,
  type GalleryPhoto,
  type Rotation,
} from "@memoria/shared";
import { encode, fitSize, putDerivative } from "./derivatives.ts";
import { HttpError } from "./upload.ts";

/** The rotation after turning a quarter clockwise. */
export function nextRotation(rotation: number): Rotation {
  return ((((rotation + 90) % 360) + 360) % 360) as Rotation;
}

/** The size of an image after turning it a quarter. */
export function turnedSize(size: { width: number; height: number }) {
  return { width: size.height, height: size.width };
}

/**
 * Turns a photo a quarter clockwise in Memoria: its preview is drawn turned,
 * the thumbnail is made from that, both replace the old ones, and then the
 * new rotation is saved (which changes their URLs, so every device shows the
 * new ones). The original is never changed.
 */
export async function rotatePhoto(
  photo: Pick<GalleryPhoto, "id" | "rotation">,
): Promise<{ rotation: Rotation; width: number; height: number }> {
  const response = await fetch(
    derivativeUrl("preview", photo.id, photo.rotation),
  );
  if (!response.ok) throw new HttpError(response.status, response.statusText);
  const bitmap = await createImageBitmap(await response.blob());
  const size = turnedSize(bitmap);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.translate(size.width, 0);
    context.rotate(Math.PI / 2);
    context.drawImage(bitmap, 0, 0);

    const preview = await encode(canvas, size, "preview");
    const thumb = await encode(
      canvas,
      fitSize(size.width, size.height, "thumb"),
      "thumb",
    );
    const query = new URLSearchParams({
      w: String(size.width),
      h: String(size.height),
    });
    await putDerivative(photo.id, "preview", preview, `?${query}`);
    await putDerivative(photo.id, "thumb", thumb);
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }

  const rotation = nextRotation(photo.rotation);
  const saved = await fetch(`/api/photos/${photo.id}/rotation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rotation }),
  });
  if (!saved.ok) throw new HttpError(saved.status, saved.statusText);
  return { rotation, ...size };
}
