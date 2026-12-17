import { PhotoId } from "@memoria/shared";
import { parseSearch } from "./search.ts";
import { parseUserId, type GalleryFilter } from "./gallery.ts";

/** The gallery's filter in an address: `?album=`, `?favorites=1`, `?by=`, `?videos=1`, `?q=`. */
export function galleryFilter(params: URLSearchParams): GalleryFilter {
  const album = PhotoId.safeParse(params.get("album"));
  return {
    albumId: album.success ? album.data : undefined,
    favorites: params.get("favorites") === "1",
    uploadedBy: parseUserId(params.get("by")) ?? undefined,
    videos: params.get("videos") === "1",
    search: parseSearch(params.get("q")),
  };
}
