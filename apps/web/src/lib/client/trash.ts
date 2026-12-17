import {
  MAX_SELECTED_IDS,
  TrashResponse,
  type TrashRequest,
} from "@memoria/shared";

/** Deletes, restores or (admins) permanently removes photos. Throws on failure. */
export async function changeTrash(
  action: TrashRequest["action"],
  photoIds: string[],
): Promise<TrashResponse> {
  const total: TrashResponse = { changed: 0, notAllowed: 0 };
  for (let i = 0; i < photoIds.length; i += MAX_SELECTED_IDS) {
    const response = await fetch("/api/photos/trash", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        photoIds: photoIds.slice(i, i + MAX_SELECTED_IDS),
      } satisfies TrashRequest),
    });
    if (!response.ok) throw new Error(`trash: ${response.status}`);
    const result = TrashResponse.parse(await response.json());
    total.changed += result.changed;
    total.notAllowed += result.notAllowed;
  }
  return total;
}
