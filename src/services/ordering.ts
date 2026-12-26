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
 * Makes everyone using the same key take turns until this transaction ends. Call it before reading
 * what you are about to change.
 *
 * - A board's ID covers placing, moving and removing its tasks and columns. One key for the whole
 *   board matters: a move and a column deletion touch several rows, and would otherwise deadlock.
 * - A workspace's ID covers the order of its boards.
 */
export async function takeTurns(db: Tx, key: string): Promise<void> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

/** Held while putting labels on tasks and while deleting labels, which touch the same rows in opposite orders. */
export const labelsKey = (workspaceId: string): string => `labels:${workspaceId}`;
