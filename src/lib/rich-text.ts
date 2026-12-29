import { imageId, imagePath } from "./media";
import { Node, Extension, getSchema, type JSONContent, markInputRule, markPasteRule } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import type { MarkType } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import type { BlockContent, ListItem, Nodes, PhrasingContent, Root, RootContent, TableRow } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

/*
 * Descriptions are stored as Markdown. The editor works on a document, so text is read into one and
 * written back, both through the parser that also shows it. `survives` tells whether that loses anything.
 */

/**
 * Styles typed as Markdown. As in Markdown, the marker must touch the text: the stock rules also take
 * "2 * 3 * 4" for italics.
 */
const TYPED: Record<string, string[]> = {
  bold: ["\\*\\*", "__"],
  italic: ["\\*", "_"],
};
const typedStyle = (marker: string, end: string) => {
  const mark = marker.at(-1)!;
  return `(?:^|\\s)(${marker}(?![\\s${mark}])([^${mark}]*[^\\s${mark}])${marker})${end}`;
};

const kit = StarterKit.configure({
  // Markdown has no underline.
  underline: false,
  link: { openOnClick: false, defaultProtocol: "https" },
});

const kitExtensions = Extension.create({
  name: "plankKit",
  addExtensions() {
    const parts = kit.config.addExtensions?.call({ ...this, options: kit.options, parent: undefined } as never) ?? [];
    return (parts as Extension[]).map((part) => {
      // Markdown allows code in links and in bold text. The stock rule does not.
      if (part.name === "code") return part.extend({ excludes: "" } as object);
      const markers = TYPED[part.name];
      if (!markers) return part;
      return part.extend({
        addInputRules(this: { type: MarkType }) {
          return markers.map((marker) => markInputRule({ find: new RegExp(typedStyle(marker, "$")), type: this.type }));
        },
        addPasteRules(this: { type: MarkType }) {
          return markers.map((marker) =>
            markPasteRule({ find: new RegExp(typedStyle(marker, "(?=\\s|[.,;:!?)]|$)"), "g"), type: this.type }),
          );
        },
      } as object);
    });
  },
});

/** What a description can hold. A Markdown table cell is one line of text. */
export const richTextExtensions = [
  Node.create({
    name: "taskImage", group: "inline", inline: true, atom: true,
    addOptions: () => ({ source: (() => undefined) as (id: string) => string | undefined }),
    addAttributes: () => ({ id: {}, alt: {} }),
    renderHTML({ node }) {
      const src = this.options.source(node.attrs.id);
      return src ? ["img", { src, alt: node.attrs.alt, class: "max-h-72 rounded-md object-contain" }] : ["span", {}, "Image unavailable"];
    },
  }),
  kitExtensions,
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false }, tableCell: false, tableHeader: false }),
  TableCell.extend({ content: "paragraph" }),
  TableHeader.extend({ content: "paragraph" }),
];

const parser = unified().use(remarkParse).use(remarkGfm);
const writer = unified().use(remarkGfm).use(remarkStringify, { bullet: "-", rule: "-", listItemIndent: "one" });

type Mark = NonNullable<JSONContent["marks"]>[number];
const STYLES = { strong: "bold", emphasis: "italic", delete: "strike" } as const;

function readInline(nodes: PhrasingContent[], marks: Mark[] = []): JSONContent[] {
  return nodes.flatMap((node): JSONContent[] => {
    switch (node.type) {
      case "text":
        // A single line break shows as a space.
        return node.value ? [{ type: "text", text: node.value.replace(/\s*\n\s*/g, " "), marks }] : [];
      case "image": {
        const id = imageId(node.url);
        if (!id || node.title || marks.length) throw new Error("Unsupported image");
        return [{ type: "taskImage", attrs: { id, alt: node.alt ?? "" } }];
      }
      case "inlineCode":
        return [{ type: "text", text: node.value, marks: [...marks, { type: "code" }] }];
      case "break":
        return [{ type: "hardBreak" }];
      case "strong":
      case "emphasis":
      case "delete":
        return readInline(node.children, [...marks, { type: STYLES[node.type] }]);
      case "link":
        return readInline(node.children, [...marks, { type: "link", attrs: { href: node.url, title: node.title ?? null } }]);
      default:
        throw new Error(`The editor cannot hold ${node.type}.`);
    }
  });
}

const paragraph = (nodes: PhrasingContent[]): JSONContent => ({ type: "paragraph", content: readInline(nodes) });

function readBlock(node: RootContent): JSONContent {
  switch (node.type) {
    case "paragraph":
      return paragraph(node.children);
    case "heading":
      return { type: "heading", attrs: { level: node.depth }, content: readInline(node.children) };
    case "blockquote":
      return { type: "blockquote", content: node.children.map(readBlock) };
    case "thematicBreak":
      return { type: "horizontalRule" };
    case "code":
      return {
        type: "codeBlock",
        attrs: { language: node.lang ?? null },
        content: node.value ? [{ type: "text", text: node.value }] : [],
      };
    case "list": {
      const tasks = node.children.filter(({ checked }) => typeof checked === "boolean").length;
      if (tasks && tasks < node.children.length) throw new Error("The editor cannot mix tasks and plain items in a list.");
      if (tasks && node.ordered) throw new Error("The editor cannot number tasks.");
      return {
        type: tasks ? "taskList" : node.ordered ? "orderedList" : "bulletList",
        ...(node.ordered && { attrs: { start: node.start ?? 1 } }),
        content: node.children.map(({ checked, children }) => {
          const content = children.map(readBlock);
          // The editor's list items always begin with a paragraph.
          if (content[0]?.type !== "paragraph") content.unshift({ type: "paragraph" });
          return tasks ? { type: "taskItem", attrs: { checked }, content } : { type: "listItem", content };
        }),
      };
    }
    case "table":
      return {
        type: "table",
        content: node.children.map((row, index) => ({
          type: "tableRow",
          // Rows may be short in Markdown, but not in the editor.
          content: node.children[0]!.children.map((_, column) => ({
            type: index ? "tableCell" : "tableHeader",
            attrs: { align: node.align?.[column] ?? null },
            content: [paragraph(row.children[column]?.children ?? [])],
          })),
        })),
      };
    default:
      throw new Error(`The editor cannot hold ${node.type}.`);
  }
}

/** Reads Markdown into a document. Throws if it has something the editor cannot hold. */
export function readMarkdown(markdown: string): JSONContent {
  const content = parser.parse(markdown).children.map(readBlock);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** Reads pasted text as Markdown if it has any formatting the editor can hold. */
export function readFormatted(text: string): JSONContent | null {
  try {
    const doc = readMarkdown(text);
    const formatted = doc.content?.some(
      ({ type, content }) => type !== "paragraph" || content?.some(({ marks }) => marks?.length),
    );
    return formatted ? doc : null;
  } catch {
    return null;
  }
}

const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>]+[^\s<>.,;:!?'")\]]/g;

/** Makes plain web addresses links, as they will be shown. Escaping would otherwise break them. */
function linkAddresses(node: JSONContent): JSONContent[] {
  const { text, marks = [] } = node;
  if (!text || marks.some(({ type }) => type === "link" || type === "code")) return [node];
  const pieces: JSONContent[] = [];
  let end = 0;
  for (const { 0: shown, index } of text.matchAll(ADDRESS)) {
    const href = shown.startsWith("www.") ? `http://${shown}` : shown;
    if (index > end) pieces.push({ ...node, text: text.slice(end, index) });
    pieces.push({ ...node, text: shown, marks: [...marks, { type: "link", attrs: { href } }] });
    end = index + shown.length;
  }
  if (end < text.length) pieces.push({ ...node, text: text.slice(end) });
  return pieces;
}

const same = (a: Mark, b: Mark) => a.type === b.type && a.attrs?.href === b.attrs?.href;

/** Nests runs of styled text, each time by the style that reaches furthest. */
function writeInline(nodes: JSONContent[]): PhrasingContent[] {
  const [first] = nodes;
  if (!first) return [];
  if (first.type === "taskImage") return [
    { type: "image", url: imagePath(first.attrs!.id), alt: first.attrs!.alt }, ...writeInline(nodes.slice(1)),
  ];
  if (first.type === "hardBreak") return [{ type: "break" }, ...writeInline(nodes.slice(1))];
  const reach = (mark: Mark) => {
    const end = nodes.findIndex(({ marks }) => !marks?.some((other) => same(mark, other)));
    return end < 0 ? nodes.length : end;
  };
  const [mark] = (first.marks ?? []).filter(({ type }) => type !== "code").sort((a, b) => reach(b) - reach(a));
  if (!mark) {
    const code = first.marks?.some(({ type }) => type === "code");
    return [{ type: code ? "inlineCode" : "text", value: first.text ?? "" }, ...writeInline(nodes.slice(1))];
  }
  const end = reach(mark);
  const inside = writeInline(
    nodes.slice(0, end).map((node) => ({ ...node, marks: node.marks?.filter((other) => !same(mark, other)) })),
  );
  const after = writeInline(nodes.slice(end));
  if (mark.type === "link") {
    return [{ type: "link", url: String(mark.attrs?.href ?? ""), title: mark.attrs?.title ?? null, children: inside }, ...after];
  }
  // Styles cannot begin or end with a space in Markdown, so spaces move outside.
  const before: PhrasingContent[] = [];
  const head = inside[0];
  if (head?.type === "text") {
    const space = /^\s*/.exec(head.value)![0];
    head.value = head.value.slice(space.length);
    if (space) before.push({ type: "text", value: space });
  }
  const tail = inside.at(-1);
  if (tail?.type === "text") {
    const kept = tail.value.trimEnd();
    if (kept !== tail.value) after.unshift({ type: "text", value: tail.value.slice(kept.length) });
    tail.value = kept;
  }
  const children = inside.filter((node) => node.type !== "text" || node.value);
  const type = mark.type === "bold" ? "strong" : mark.type === "italic" ? "emphasis" : "delete";
  return [...before, ...(children.length ? [{ type, children } as PhrasingContent] : []), ...after];
}

/** The text of a block, without spaces and line breaks at its ends, which Markdown does not keep. */
function writeText({ content = [] }: JSONContent): PhrasingContent[] {
  const nodes = writeInline(content.flatMap(linkAddresses));
  const blank = (node?: PhrasingContent) => node?.type === "break" || (node?.type === "text" && !node.value.trim());
  while (blank(nodes[0])) nodes.shift();
  while (blank(nodes.at(-1))) nodes.pop();
  const [first] = nodes;
  if (first?.type === "text") first.value = first.value.trimStart();
  const last = nodes.at(-1);
  if (last?.type === "text") last.value = last.value.trimEnd();
  return nodes;
}

/** Writes blocks, leaving out empty ones: Markdown has no empty paragraphs. */
const writeBlocks = (nodes: JSONContent[] = []) => nodes.flatMap(writeBlock);

function writeBlock(node: JSONContent): BlockContent[] {
  switch (node.type) {
    case "paragraph": {
      const children = writeText(node);
      return children.length ? [{ type: "paragraph", children }] : [];
    }
    case "heading": {
      const children = writeText(node);
      return children.length ? [{ type: "heading", depth: node.attrs?.level, children }] : [];
    }
    case "blockquote": {
      const children = writeBlocks(node.content);
      return children.length ? [{ type: "blockquote", children }] : [];
    }
    case "horizontalRule":
      return [{ type: "thematicBreak" }];
    case "codeBlock":
      return [
        { type: "code", lang: node.attrs?.language || null, value: node.content?.map(({ text }) => text ?? "").join("") ?? "" },
      ];
    case "bulletList":
    case "orderedList":
    case "taskList": {
      const tasks = node.type === "taskList";
      const children = (node.content ?? []).flatMap((item): ListItem[] => {
        const inside = writeBlocks(item.content);
        // Markdown would show a task without text as "[ ]".
        if (tasks && !inside.length) return [];
        return [
          {
            type: "listItem",
            checked: tasks && inside[0]?.type === "paragraph" ? Boolean(item.attrs?.checked) : null,
            spread: inside.some(({ type }) => type !== "paragraph" && type !== "list"),
            children: inside,
          },
        ];
      });
      const ordered = node.type === "orderedList";
      return children.length ? [{ type: "list", ordered, start: ordered ? (node.attrs?.start ?? 1) : null, spread: false, children }] : [];
    }
    case "table":
      return [
        {
          type: "table",
          align: node.content?.[0]?.content?.map(({ attrs }) => attrs?.align ?? null),
          children: (node.content ?? []).map(
            (row): TableRow => ({
              type: "tableRow",
              children: (row.content ?? []).map((cell) => ({ type: "tableCell", children: writeText(cell.content?.[0] ?? {}) })),
            }),
          ),
        },
      ];
    default:
      throw new Error(`Markdown cannot hold ${node.type}.`);
  }
}

export function writeMarkdown(doc: JSONContent): string {
  const root: Root = { type: "root", children: writeBlocks(doc.content) };
  return writer.stringify(root).trim();
}

const MARKS = new Set(["strong", "emphasis", "delete", "link"]);
type ShownNode = { type: string; children?: ShownNode[]; value?: string } & Record<string, unknown>;

/**
 * What a text shows: its blocks, and in them runs of text with their styles. Bold in a link and a link
 * in bold come out the same. Positions, and whether a list was spaced out, do not count.
 */
function shape(node: ShownNode, marks: string[] = []): unknown[] {
  const { type, children, value, ...rest } = node;
  const kept = JSON.stringify({ ...rest, position: undefined, spread: undefined });
  if (MARKS.has(type)) return children?.flatMap((child) => shape(child, [...marks, type + kept])) ?? [];
  const styles = [...new Set(marks)].sort().join();
  if (!children) return [{ type, value: type === "text" ? value?.replace(/\s*\n\s*/g, " ") : value, kept, styles }];
  const runs: unknown[] = [];
  let last: { type: string; value?: string; kept: string; styles: string } | undefined;
  for (const item of children.flatMap((child) => shape(child, marks)) as NonNullable<typeof last>[]) {
    if (last && item.type === "text" && last.type === "text" && last.styles === item.styles) {
      last.value = `${last.value}${item.value}`;
    } else {
      last = item;
      runs.push(item);
    }
  }
  return [{ type, kept, runs }];
}
const shapeOf = (markdown: string): string => JSON.stringify(shape(parser.parse(markdown) as Nodes as ShownNode));

/** Whether the editor can hold this text without changing how it is shown. */
export function survives(markdown: string): boolean {
  try {
    const doc = readMarkdown(markdown);
    getSchema(richTextExtensions).nodeFromJSON(doc).check();
    return shapeOf(markdown) === shapeOf(writeMarkdown(doc));
  } catch {
    return false;
  }
}
