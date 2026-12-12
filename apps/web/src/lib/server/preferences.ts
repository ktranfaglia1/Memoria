import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { users } from "./schema.ts";

/** Light or dark. Dark unless the person chose light in the account menu. */
export const Theme = z.enum(["light", "dark"]);
export type Theme = z.infer<typeof Theme>;
export const DEFAULT_THEME: Theme = "dark";

/** The theme saved to this account, or null if they never chose one. */
export async function savedTheme(
  db: Db,
  userId: string,
): Promise<Theme | null> {
  const row = await db
    .select({ theme: users.theme })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row?.theme ?? null;
}

export async function saveTheme(
  db: Db,
  userId: string,
  theme: Theme,
): Promise<void> {
  await db.update(users).set({ theme }).where(eq(users.id, userId));
}
