import type { ClientEvent } from "@memoria/shared";
import { lt } from "drizzle-orm";
import type { Db } from "./db.ts";
import { clientEvents } from "./schema.ts";

/** Problem reports are kept this long. */
export const CLIENT_EVENT_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** Stores a browser's problem reports and prunes old ones. */
export async function recordClientEvents(
  db: Db,
  userId: string,
  userAgent: string | null,
  events: ClientEvent[],
  now = Date.now(),
): Promise<void> {
  const rows = events.map(({ kind, photoId, message, at, ...detail }) => ({
    userId,
    kind,
    photoId,
    message,
    detail: JSON.stringify(detail),
    userAgent: userAgent?.slice(0, 300) ?? null,
    // A wrong device clock shouldn't put a report far in the future.
    occurredAt: Math.min(at, now),
    receivedAt: now,
  }));
  // D1 allows at most 100 bound values in one statement: 8 per row.
  const inserts = [];
  for (let i = 0; i < rows.length; i += 10) {
    inserts.push(db.insert(clientEvents).values(rows.slice(i, i + 10)));
  }
  await db.batch([
    db
      .delete(clientEvents)
      .where(lt(clientEvents.receivedAt, now - CLIENT_EVENT_TTL_MS)),
    ...inserts,
  ]);
}
