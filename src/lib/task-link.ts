/** The address of a task, without the filters or view of whoever is looking at it. */
export function taskPath(slug: string, boardKey: string, number: number, { full = false } = {}): string {
  return `/w/${slug}/b/${boardKey}?task=${boardKey}-${number}${full ? "&full=1" : ""}`;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!);

/** A task link to paste into a chat. Private links have no preview there, so the title goes along. */
export function linkText(key: string, title: string, url: string): { plain: string; html: string } {
  const name = `${key} ${title}`;
  return { plain: `${name}\n${url}`, html: `<a href="${escapeHtml(url)}">${escapeHtml(name)}</a>` };
}
