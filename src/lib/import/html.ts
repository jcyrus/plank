import { gfm } from "@joplin/turndown-plugin-gfm";
import TurndownService from "turndown";

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", hr: "---" });
turndown.use(gfm);
// The editor's checkboxes sit inside a label, which the standard rule does not expect.
turndown.addRule("checkbox", {
  filter: (node) => node.nodeName === "INPUT",
  replacement: () => "",
});
turndown.addRule("taskItem", {
  filter: (node) => node.nodeName === "LI" && node.getAttribute("data-type") === "taskItem",
  replacement: (content, node) => {
    const done = (node as Element).getAttribute("data-checked") === "true";
    return `- [${done ? "x" : " "}] ${content.trim().replace(/\n{2,}/g, "\n").replace(/\n/g, "\n  ")}\n`;
  },
});

const attribute = (tag: string, name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "";

/** Converts Plane's editor HTML. Its own elements are replaced first, because they look empty to a converter. */
export function toMarkdown(html: string, nameOf: (userId: string) => string | undefined): { text: string; images: number } {
  let images = 0;
  const plain = html
    .replace(/<image-component\b[^<>]*>(?:\s*<\/image-component>)?|<img\b[^<>]*>/g, (tag) => {
      // Uploaded images are only an ID that needs a Plane login. Linked ones have an address and are kept.
      if (/^https?:\/\//.test(attribute(tag, "src"))) return `<img src="${attribute(tag, "src")}" alt="Image">`;
      images++;
      return "<p><em>Image not imported</em></p>";
    })
    .replace(/<mention-component\b[^<>]*>(?:\s*<\/mention-component>)?/g, (tag) => {
      const name = nameOf(attribute(tag, "entity_identifier"));
      return name ? `@${name.replace(/[&<>]/g, "")}` : "@someone";
    });
  const text = turndown
    .turndown(plain)
    // Plank never renders HTML, and this is how the converter writes line breaks inside table cells.
    .replace(/^\|.*$/gm, (row) => row.replace(/\s*<br\s*\/?>\s*/g, " "));
  return { text: text.trim(), images };
}
