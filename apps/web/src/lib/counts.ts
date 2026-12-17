const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** "1 photo", "2 videos", or "59 photos and 2 videos". */
export function countMedia(photos: number, videos: number): string {
  if (videos === 0) return plural(photos, "photo");
  if (photos === 0) return plural(videos, "video");
  return `${plural(photos, "photo")} and ${plural(videos, "video")}`;
}

/** A photo or video, as the pages know it. */
export interface Item {
  contentType: string;
}

const isVideo = (item: Item) => item.contentType.startsWith("video/");

export function splitMedia(items: Item[]): { photos: number; videos: number } {
  const videos = items.filter(isVideo).length;
  return { photos: items.length - videos, videos };
}

/** What these are: "1 video", "3 photos and 1 video". */
export function countItems(items: Item[]): string {
  const { photos, videos } = splitMedia(items);
  return countMedia(photos, videos);
}

/** For the middle of a sentence: "this video", or how many of each. */
export const theseItems = (items: Item[]): string =>
  items.length === 1
    ? `this ${isVideo(items[0]!) ? "video" : "photo"}`
    : countItems(items);

/** For the start of a message: "Video", or how many of each. */
export const nameItems = (items: Item[]): string =>
  items.length === 1
    ? isVideo(items[0]!)
      ? "Video"
      : "Photo"
    : countItems(items);
