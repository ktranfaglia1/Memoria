import { isIos } from "./ios.ts";
import { restoreOriginal } from "./restore.ts";
import { savesWithShareSheet } from "./save-photo.ts";
import { zip } from "./zip.ts";

/** Photos in one download. */
export const MAX_DOWNLOAD = 100;
const MB = 1024 * 1024;
/** They're all held in the browser; an iPhone has much less room for that. */
const maxBytes = () => (isIos() ? 300 : 1024) * MB;
/** Fetched at the same time. */
const AT_ONCE = 3;

export interface Gathered {
  /** In the order chosen. */
  files: File[];
  /** Only on the home PC, which is off. */
  pcOff: number;
  /** Past what one download holds. */
  tooMany: number;
  failed: number;
}

/** The name in a Content-Disposition header, as [file].ts writes it. */
export function fileNameFrom(header: string | null): string | null {
  const encoded = /filename\*=UTF-8''([^;]+)/.exec(header ?? "")?.[1];
  try {
    return encoded ? decodeURIComponent(encoded) : null;
  } catch {
    return null;
  }
}

/**
 * Fetches photos' originals, asking the home PC for the ones that are only
 * there. Photos that can't be had are counted, not fatal.
 */
export async function gather(
  photos: { id: string; date: number }[],
  signal: AbortSignal,
  onProgress: (done: number, waitingForPc: boolean) => void,
): Promise<Gathered> {
  const files: (File | undefined)[] = [];
  const result = { pcOff: 0, tooMany: 0, failed: 0 };
  let bytes = 0;
  let done = 0;
  let onPc = 0;
  let next = 0;
  let pcIsOff = false;
  const report = () => onProgress(done, onPc > 0);

  async function one(photo: { id: string; date: number }) {
    const url = `/api/photos/${photo.id}/original`;
    let response = await fetch(url, { signal });
    if (response.status === 409) {
      if (pcIsOff) return "pcOff";
      onPc += 1;
      report();
      try {
        const outcome = await restoreOriginal(photo.id, signal, () => {});
        if (outcome.state === "offline") {
          pcIsOff = true;
          return "pcOff";
        }
        if (outcome.state === "failed") return "failed";
      } finally {
        onPc -= 1;
      }
      response = await fetch(url, { signal });
    }
    if (!response.ok) return "failed";
    const size = Number(response.headers.get("Content-Length"));
    if (bytes + size > maxBytes()) {
      await response.body?.cancel();
      return "tooMany";
    }
    bytes += size;
    const name =
      fileNameFrom(response.headers.get("Content-Disposition")) ?? photo.id;
    return new File([await response.blob()], name, {
      type: response.headers.get("Content-Type") ?? "",
      lastModified: photo.date,
    });
  }

  async function worker() {
    while (next < photos.length) {
      const i = next++;
      let got: Awaited<ReturnType<typeof one>>;
      try {
        got = await one(photos[i]!);
      } catch (error) {
        if (signal.aborted) throw error;
        got = "failed";
      }
      if (typeof got === "string") result[got] += 1;
      else files[i] = got;
      done += 1;
      report();
    }
  }

  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  signal.throwIfAborted();
  return { files: files.filter((file) => file !== undefined), ...result };
}

/** Whether these go to Photos through the share sheet (iPhone and iPad). */
export const sharesFiles = (files: File[]): boolean =>
  savesWithShareSheet() && navigator.canShare({ files });

/** Saves to the Downloads folder: a photo as it is, several as one .zip. */
export async function downloadFiles(files: File[]): Promise<void> {
  const one = files.length === 1 ? files[0]! : null;
  const day = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(one ?? (await zip(files)));
  link.download = one?.name ?? `Memoria ${day}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Long enough for the browser to have started reading it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Which photos aren't in a download, and why; null if they all are. */
export function leftOut({
  pcOff,
  tooMany,
  failed,
}: Omit<Gathered, "files">): string | null {
  const parts = [
    pcOff > 0 && `${pcOff} only on the home PC, which is off or asleep`,
    tooMany > 0 && `${tooMany} too many for one download`,
    failed > 0 && `${failed} that couldn't be fetched`,
  ].filter((part) => part !== false);
  return parts.length > 0 ? `Left out: ${parts.join("; ")}.` : null;
}
