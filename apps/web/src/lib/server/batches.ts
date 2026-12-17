/** A photo as Upload's "Recently added" needs it. */
export interface RecentPhoto {
  id: string;
  rotation: number;
  isVideo: boolean;
  /** When it was added to Memoria (ms since epoch). */
  addedAt: number;
  uploaderId: string | null;
  uploaderName: string | null;
}

/** Photos one person added in one sitting. */
export interface Batch<T extends RecentPhoto = RecentPhoto> {
  uploaderId: string | null;
  uploaderName: string | null;
  /** The newest photo's time. */
  addedAt: number;
  count: number;
  videos: number;
  /** The batch may go on past the photos that were looked at. */
  more: boolean;
  /** The first few, newest first, for thumbnails. */
  shown: T[];
}

/** A pause longer than this starts a new batch. */
export const BATCH_GAP_MS = 60 * 60 * 1000;

/**
 * Groups photos (newest first) into batches: runs by the same person with no
 * pause over an hour. `complete` says the list holds every photo there is;
 * otherwise the last batch is marked `more`.
 */
export function groupBatches<T extends RecentPhoto>(
  photos: T[],
  { shown = 6, limit = 3, complete = false } = {},
): Batch<T>[] {
  const batches: Batch<T>[] = [];
  let previous: T | undefined;
  for (const photo of photos) {
    const current = batches.at(-1);
    if (
      current &&
      previous &&
      photo.uploaderId === current.uploaderId &&
      previous.addedAt - photo.addedAt <= BATCH_GAP_MS
    ) {
      current.count++;
      if (photo.isVideo) current.videos++;
      if (current.shown.length < shown) current.shown.push(photo);
    } else {
      batches.push({
        uploaderId: photo.uploaderId,
        uploaderName: photo.uploaderName,
        addedAt: photo.addedAt,
        count: 1,
        videos: photo.isVideo ? 1 : 0,
        more: false,
        shown: [photo],
      });
    }
    previous = photo;
  }
  const last = batches.at(-1);
  if (last && !complete) last.more = true;
  return batches.slice(0, limit);
}

/** "12 photos", "1 video", "40+ photos and videos". */
export function describeBatch({ count, videos, more }: Batch): string {
  const n = `${count.toLocaleString("en-US")}${more ? "+" : ""}`;
  const plural = count === 1 && !more ? "" : "s";
  if (videos === 0) return `${n} photo${plural}`;
  if (videos === count) return `${n} video${plural}`;
  return `${n} photos and videos`;
}
