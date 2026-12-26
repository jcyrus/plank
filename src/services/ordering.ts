import { sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { Tx } from "@/lib/db/tenant";

/** Where an item was dropped: the items directly above and below it, or null at an edge. */
export interface Neighbours {
  aboveId: string | null;
  belowId: string | null;
}
interface Positioned {
  id: string;
  position: string;
}

/**
 * The key that puts `movedId` where it was dropped. `siblings` are the destination's current items in
 * order. Only one neighbour is used, because someone may have added items between the two since.
 */
export function positionFor(siblings: Positioned[], movedId: string | null, { aboveId, belowId }: Neighbours): string {
  const others = siblings.filter(({ id }) => id !== movedId);
  const above = others.findIndex(({ id }) => id === aboveId);
  const below = others.findIndex(({ id }) => id === belowId);
  // After the item above; else before the item below; else, if both are gone, at the end.
  const index = above >= 0 ? above + 1 : below >= 0 ? below : others.length;
  return generateKeyBetween(others[index - 1]?.position ?? null, others[index]?.position ?? null);
}

/**
 * Makes everyone placing items in the same list take turns until this transaction ends. Call it
 * before reading the siblings. A unique index on position backs it up.
 */
export async function lockPositions(db: Tx, listId: string): Promise<void> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${listId}, 0))`);
}
