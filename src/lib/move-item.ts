/**
 * The list after dropping an item, following the server's rule: after the item above, else before
 * the item below, else at the end.
 */
export function moveItem<T extends { id: string }>(
  items: T[],
  moved: T,
  { aboveId, belowId }: { aboveId: string | null; belowId: string | null },
): T[] {
  const rest = items.filter(({ id }) => id !== moved.id);
  const above = rest.findIndex(({ id }) => id === aboveId);
  const below = rest.findIndex(({ id }) => id === belowId);
  const index = above >= 0 ? above + 1 : below >= 0 ? below : rest.length;
  return [...rest.slice(0, index), moved, ...rest.slice(index)];
}
