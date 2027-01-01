import { z } from "zod";

/*
 * Unsaved page text, kept in this tab only. Links ask before leaving, but the browser's Back button cannot be made to,
 * so the text waits here instead.
 */

const text = z.object({ title: z.string(), body: z.string() });
const schema = text.extend({
  /** What the person began from, to tell whether someone else has changed the page since. */
  base: text.extend({ version: z.number() }),
});
export type PageDraft = z.infer<typeof schema>;

const keyOf = (pageId: string): string => `plank:page-draft:${pageId}`;

export function readDraft(pageId: string): PageDraft | null {
  try {
    return schema.safeParse(JSON.parse(window.sessionStorage.getItem(keyOf(pageId)) ?? "null")).data ?? null;
  } catch {
    return null;
  }
}
export function keepDraft(pageId: string, draft: PageDraft): void {
  try {
    window.sessionStorage.setItem(keyOf(pageId), JSON.stringify(draft));
  } catch {
    // Full or switched off. The text is still in the editor.
  }
}
export function dropDraft(pageId: string): void {
  try {
    window.sessionStorage.removeItem(keyOf(pageId));
  } catch {
    // Nothing was kept either.
  }
}
