/** A page as the list shows it. */
export interface PageSummary {
  id: string;
  parentId: string | null;
  title: string;
  kind: "doc" | "table";
  /** Whether board guests can read it. */
  shared: boolean;
}
type Node = Pick<PageSummary, "id" | "parentId">;

export const MAX_DEPTH = 5;

/** How many levels down a page is. One at the top is 1. */
export function depthOf(pages: Node[], id: string): number {
  const parents = new Map(pages.map((page) => [page.id, page.parentId]));
  let depth = 0;
  // Bounded, so that damaged data cannot loop for ever.
  for (let at: string | null | undefined = id; at && depth <= pages.length; at = parents.get(at)) depth += 1;
  return depth;
}

/** The page and every page below it. */
export function subtreeOf(pages: Node[], id: string): string[] {
  const found = new Set([id]);
  for (const at of found) for (const page of pages) if (page.parentId === at) found.add(page.id);
  return [...found];
}

/** How many levels a page and those below it take up. One alone takes 1. */
export function heightOf(pages: Node[], id: string): number {
  const below = new Set(subtreeOf(pages, id));
  const inside = pages.filter((page) => below.has(page.id)).map((page) => (page.id === id ? { ...page, parentId: null } : page));
  return Math.max(1, ...inside.map((page) => depthOf(inside, page.id)));
}

export const childrenOf = <T extends Node>(pages: T[], parentId: string | null): T[] => pages.filter((page) => page.parentId === parentId);

/** Every page in reading order, with how deep it is. */
export function outline<T extends Node>(pages: T[], parentId: string | null = null, depth = 1): (T & { depth: number })[] {
  return childrenOf(pages, parentId).flatMap((page) => [{ ...page, depth }, ...outline(pages, page.id, depth + 1)]);
}
