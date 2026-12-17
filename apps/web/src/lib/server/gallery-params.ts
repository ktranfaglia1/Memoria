import { PhotoId } from "@memoria/shared";
import { parseUserId, type GalleryFilter } from "./gallery.ts";

/** The gallery's filter in an address: `?album=`, `?favorites=1`, `?by=`. */
export function galleryFilter(params: URLSearchParams): GalleryFilter {
  const album = PhotoId.safeParse(params.get("album"));
  return {
    albumId: album.success ? album.data : undefined,
    favorites: params.get("favorites") === "1",
    uploadedBy: parseUserId(params.get("by")) ?? undefined,
  };
}
