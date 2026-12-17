import type { GalleryPage, GalleryPhoto } from "@memoria/shared";

/** Newest first, the gallery's order. */
export function byDateDesc(a: GalleryPhoto, b: GalleryPhoto) {
  return b.date - a.date || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0);
}

/**
 * The photos on screen brought up to date with a fresh first page: new ones
 * appear, deleted ones go, and whatever was loaded beyond that page stays.
 * `cursor` is undefined when the list still ends where it did.
 */
export function mergeLatest(
  shown: GalleryPhoto[],
  page: GalleryPage,
): { photos: GalleryPhoto[]; cursor: string | null | undefined } {
  const last = page.photos.at(-1);
  const beyond =
    page.nextCursor === null || !last
      ? []
      : shown.filter((photo) => byDateDesc(photo, last) > 0);
  return {
    photos: [...page.photos, ...beyond],
    cursor: beyond.length > 0 ? undefined : page.nextCursor,
  };
}

/** What can change behind an open page's back: where a photo has got to. */
export function withStatus(
  photo: GalleryPhoto,
  fresh: GalleryPhoto,
): GalleryPhoto {
  return {
    ...photo,
    onDrive: fresh.onDrive,
    importing: fresh.importing,
    originalInCloud: fresh.originalInCloud,
    hasThumb: fresh.hasThumb,
    hasPreview: fresh.hasPreview,
    commentCount: fresh.commentCount,
  };
}
