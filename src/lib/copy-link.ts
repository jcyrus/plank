import { linkText } from "./task-link";

/** Copies a task's title and link. False if the browser would not, and the link was shown instead. */
export async function copyTaskLink(key: string, title: string, url: string): Promise<boolean> {
  const { plain, html } = linkText(key, title, url);
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([plain], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ]);
    return true;
  } catch {
    // Some browsers copy plain text only.
  }
  try {
    await navigator.clipboard.writeText(plain);
    return true;
  } catch {
    // Without HTTPS there is no clipboard to write to.
    window.prompt("Copy this link:", url);
    return false;
  }
}
