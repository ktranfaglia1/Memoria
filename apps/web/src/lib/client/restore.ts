import { RestoreResponse, type PcStatus } from "@memoria/shared";

/** How often to ask again while the home PC is sending an original. */
const POLL_MS = 3000;
/** Give up waiting after this long (a big video on a slow upload). */
const GIVE_UP_MS = 30 * 60 * 1000;

export type RestoreOutcome =
  | { state: "ready" }
  | { state: "offline" }
  | { state: "failed"; message: string };

/**
 * Asks the home PC for an original and waits until it is in the cloud.
 * `onFetching` is called once the PC has the request.
 */
export async function restoreOriginal(
  photoId: string,
  signal: AbortSignal,
  onFetching: () => void,
): Promise<RestoreOutcome> {
  const startedAt = Date.now();
  let told = false;
  for (;;) {
    const response = await fetch(`/api/photos/${photoId}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal,
    });
    if (!response.ok) {
      return { state: "failed", message: "Something went wrong. Try again." };
    }
    const result = RestoreResponse.parse(await response.json());
    if (result.state === "ready") return { state: "ready" };
    if (result.state === "offline") return { state: "offline" };
    if (result.state === "failed") {
      return { state: "failed", message: result.message ?? "" };
    }
    if (!told) {
      told = true;
      onFetching();
    }
    if (Date.now() - startedAt > GIVE_UP_MS) {
      return { state: "failed", message: "It's taking too long." };
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    signal.throwIfAborted();
  }
}

export async function pcStatus(): Promise<PcStatus> {
  const response = await fetch("/api/pc");
  if (!response.ok) throw new Error(`pc: ${response.status}`);
  return (await response.json()) as PcStatus;
}

/** Asks the home PC to sync now; false if it isn't on. */
export async function syncNow(): Promise<boolean> {
  const response = await fetch("/api/pc/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!response.ok) throw new Error(`sync: ${response.status}`);
  return ((await response.json()) as { sent: boolean }).sent;
}
