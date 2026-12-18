/**
 * When the site asks the home PC to save new uploads by itself: once nothing
 * new has arrived for 15 minutes, so a whole batch gets one sync. Uploads
 * that keep trickling in still get one two hours after the first.
 */
export const SYNC_QUIET_MS = 15 * 60 * 1000;
export const SYNC_LATEST_MS = 2 * 60 * 60 * 1000;

/** When to ask, given when this batch's first upload finished and now. */
export function syncAt(first: number, now: number): number {
  return Math.min(now + SYNC_QUIET_MS, first + SYNC_LATEST_MS);
}
