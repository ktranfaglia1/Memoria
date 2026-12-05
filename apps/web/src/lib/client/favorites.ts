/** Hearts (or un-hearts) a photo for the signed-in person. Throws on failure. */
export async function setFavorite(
  photoId: string,
  favorite: boolean,
): Promise<void> {
  const response = await fetch(`/api/photos/${photoId}/favorite`, {
    method: favorite ? "PUT" : "DELETE",
  });
  if (!response.ok) throw new Error(`favorite: ${response.status}`);
}
