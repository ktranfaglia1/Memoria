import type { GalleryPhoto } from "@memoria/shared";
import { isIos } from "./ios.ts";

/** Bigger files go to Files as before: the share sheet needs them in memory. */
const MAX_SHARE_BYTES = 300 * 1024 * 1024;

/**
 * Whether saving goes through the share sheet. On an iPhone or iPad a website
 * can't put a download in Photos, only in Files; the share sheet can, with
 * "Save Image" or "Save Video".
 */
export function savesWithShareSheet(): boolean {
  if (!isIos() || typeof navigator.canShare !== "function") return false;
  return navigator.canShare({
    files: [new File(["x"], "photo.jpg", { type: "image/jpeg" })],
  });
}

/** The original, ready to share; null if it's too big or can't be shared. */
export async function originalFile(
  photo: Pick<GalleryPhoto, "id" | "originalName" | "contentType">,
  signal: AbortSignal,
): Promise<File | null> {
  const response = await fetch(`/api/photos/${photo.id}/original`, { signal });
  if (!response.ok) throw new Error(`original: ${response.status}`);
  if (Number(response.headers.get("Content-Length")) > MAX_SHARE_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const file = new File([await response.blob()], photo.originalName, {
    type: photo.contentType,
  });
  return navigator.canShare({ files: [file] }) ? file : null;
}

/**
 * Opens the share sheet. "again": fetching took so long that iOS wants a
 * fresh tap first.
 */
export async function shareFile(
  file: File,
): Promise<"done" | "again" | "failed"> {
  try {
    await navigator.share({ files: [file] });
    return "done";
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "AbortError") return "done"; // Closed without saving.
    return name === "NotAllowedError" ? "again" : "failed";
  }
}
