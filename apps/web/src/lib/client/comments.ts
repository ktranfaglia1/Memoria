import { CommentList, PhotoComment } from "@memoria/shared";
import { HttpError } from "./upload.ts";

export async function fetchComments(photoId: string): Promise<PhotoComment[]> {
  const response = await fetch(`/api/photos/${photoId}/comments`);
  if (!response.ok) throw new Error(`comments: ${response.status}`);
  return CommentList.parse(await response.json()).comments;
}

export async function postComment(
  photoId: string,
  body: string,
): Promise<PhotoComment> {
  const response = await fetch(`/api/photos/${photoId}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
  // The demo's limits say why; anything else is most likely the connection.
  if (response.status === 429) {
    const { error } = (await response.json()) as { error: string };
    throw new HttpError(429, error);
  }
  if (!response.ok) throw new Error(`comment: ${response.status}`);
  return PhotoComment.parse(await response.json());
}

export async function removeComment(id: string): Promise<void> {
  const response = await fetch(`/api/comments/${id}`, { method: "DELETE" });
  if (!response.ok) throw new Error(`delete comment: ${response.status}`);
}
