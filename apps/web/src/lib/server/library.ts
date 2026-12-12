import { sql } from "drizzle-orm";
import type { Db } from "./db.ts";
import { photos } from "./schema.ts";

/** Photos in the cloud waiting to be saved on the home PC. */
export async function waitingCount(db: Db): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(photos)
    .where(sql`${photos.status} = 'in_cloud'`)
    .get();
  return row?.n ?? 0;
}
