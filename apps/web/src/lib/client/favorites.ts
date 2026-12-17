import { MAX_SELECTED_IDS, type FavoritesRequest } from "@memoria/shared";

/** Makes a photo a favorite, or not one. Throws on failure. */
export async function setFavorite(
  photoId: string,
  favorite: boolean,
): Promise<void> {
  const response = await fetch(`/api/photos/${photoId}/favorite`, {
    method: favorite ? "PUT" : "DELETE",
  });
  if (!response.ok) throw new Error(`favorite: ${response.status}`);
}

/** The same for many at once. */
export async function setFavorites(
  photoIds: string[],
  favorite: boolean,
): Promise<void> {
  for (let i = 0; i < photoIds.length; i += MAX_SELECTED_IDS) {
    const response = await fetch("/api/photos/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        photoIds: photoIds.slice(i, i + MAX_SELECTED_IDS),
        favorite,
      } satisfies FavoritesRequest),
    });
    if (!response.ok) throw new Error(`favorites: ${response.status}`);
  }
}
