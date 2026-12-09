import { TrashResponse, type TrashRequest } from "@memoria/shared";

/** Deletes, restores or (admins) removes photos for good. Throws on failure. */
export async function changeTrash(
  action: TrashRequest["action"],
  photoIds: string[],
): Promise<TrashResponse> {
  const response = await fetch("/api/photos/trash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, photoIds } satisfies TrashRequest),
  });
  if (!response.ok) throw new Error(`trash: ${response.status}`);
  return TrashResponse.parse(await response.json());
}
