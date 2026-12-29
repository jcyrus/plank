import type { JSONContent } from "@tiptap/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/board/markdown";
import { toMarkdown } from "@/lib/import/html";
import { wikiToMarkdown } from "@/lib/import/jira-wiki";
import { readFormatted, readMarkdown, survives, writeMarkdown } from "@/lib/rich-text";

const again = (markdown: string) => writeMarkdown(readMarkdown(markdown));
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const text = (value: string): JSONContent => ({ type: "text", text: value });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
/** The text a reader sees, and which elements it is in. */
const shown = (markdown: string) => {
  const html = renderToStaticMarkup(<Markdown id="x">{markdown}</Markdown>);
  return html.replace(/^<div class="markdown">|<\/div>$/g, "");
};
const unescape = (html: string) =>
  html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("text the editor can hold", () => {
  it.each([
    "",
    "One\nstill one\n\nTwo",
    "Line  \nbreak",
    "**b** *i* _i_ ~~s~~ `c` ***both***",
    "**[bold link](https://example.com)** and [**inside**](https://example.com)",
    "# One\n\n## Two\n\n#### Four",
    "* a\n* b\n  1. c\n  2. d\n\n     more\n* e",
    "5. five\n6. six",
    "- [ ] a\n- [x] b\n  - [ ] c",
    "&copy; 2026",
    "[`code`](https://example.com) and **`bold code`**",
    "```ts\nconst a = 1;\n\nb\n```",
    "````\n```\nnested\n```\n````",
    "> quote\n>\n> - list",
    "a\n\n---\n\nb",
    "| a | b |\n| :-- | --: |\n| 1 \\| 2 | **3** |",
    "https://example.com/a_b_c?x=1&y=2, and <https://example.com>",
    "`[https://example.com](https://example.com)`",
    "1\\. not a list\n\n\\# not a heading\n\n2 \\* 3 \\* 4",
    "Ask @Mia Member about C:\\dir and snake_case_name",
  ])("keeps %j as it shows", (markdown) => {
    expect(survives(markdown)).toBe(true);
    // Writing it again changes nothing more, so repeated edits do not drift.
    expect(again(again(markdown))).toBe(again(markdown));
  });
  it("leaves a plain web address readable", () => {
    expect(again("See https://example.com/a_b, ok")).toBe("See <https://example.com/a_b>, ok");
  });
});

describe("text the editor cannot hold", () => {
  it.each(["![logo](https://example.com/p.png)", "a <b>x</b>", "<div>x</div>", "Note[^1]\n\n[^1]: n", "- plain\n- [ ] task", "[a][b]\n\n[b]: https://example.com"])(
    "refuses %j",
    (markdown) => expect(survives(markdown)).toBe(false),
  );
});

describe("what the editor can build", () => {
  const styled = (value: string, ...marks: string[]): JSONContent => ({ ...text(value), marks: marks.map((type) => ({ type })) });
  const node = (type: string, ...content: JSONContent[]): JSONContent => ({ type, content });
  const task = (...content: JSONContent[]): JSONContent => ({ type: "taskItem", attrs: { checked: true }, content });
  const br: JSONContent = { type: "hardBreak" };
  const empty: JSONContent = { type: "paragraph" };
  const code = node("codeBlock", text("a\n\n```\nb"));
  const table = node("table", node("tableRow", node("tableHeader", paragraph(text("h")))), node("tableRow", node("tableCell", empty)));
  const heading: JSONContent = { type: "heading", attrs: { level: 2 }, content: [text("a"), br, text("b")] };

  it.each([
    ["overlapping styles", [paragraph(styled("a", "bold"), styled("b", "bold", "italic"), styled("c", "italic"))], "<p><strong>a<em>b</em></strong><em>c</em></p>"],
    ["styles ending in spaces", [paragraph(text("a"), styled(" b ", "bold"), text("c"))], "<p>a <strong>b</strong> c</p>"],
    ["styled punctuation inside a word", [paragraph(text("a"), styled("(b)", "bold"), text("c"))], "<p>a<strong>(b)</strong>c</p>"],
    ["repeated line breaks", [paragraph(text("a"), br, br, text("b"), br)], "<p>a<br/><br/>b</p>"],
    ["a line that looks like a table", [paragraph(text("a | b"), br, text("--- | ---"))], "<p>a | b<br/>--- | ---</p>"],
    ["a line break in a heading", [heading], "<h2>a<br/>b</h2>"],
    ["a line break in a cell", [node("table", node("tableRow", node("tableHeader", paragraph(text("a"), br, text("b")))))], "<th>a b</th>"],
    ["two lists in a row", [node("bulletList", node("listItem", paragraph(text("a")))), node("orderedList", node("listItem", paragraph(text("b"))))], "<ul><li>a</li></ul><ol><li>b</li></ol>"],
    ["an empty bullet", [node("bulletList", node("listItem", empty), node("listItem", paragraph(text("b"))))], "<ul><li></li><li>b</li></ul>"],
    ["empty headings and quotes", [{ type: "heading", attrs: { level: 2 } }, node("blockquote", empty), paragraph(text("a"))], "<p>a</p>"],
  ] as [string, JSONContent[], string][])("keeps %s", (_, content, html) => {
    expect(shown(writeMarkdown(doc(...content))).replace(/\n/g, "")).toContain(html);
  });
  it("drops tasks without text, which would show as [ ]", () => {
    expect(writeMarkdown(doc(node("taskList", task(paragraph(text("a"))), task(empty))))).toBe("- [x] a");
  });
  it.each([["code", code, "<pre>"], ["a table", table, "<table>"], ["a quote", node("blockquote", paragraph(text("q"))), "<blockquote>"]] as const)(
    "keeps %s inside a task",
    (_, inside, tag) => {
      const markdown = writeMarkdown(doc(node("taskList", task(paragraph(text("a")), inside))));
      expect(shown(markdown)).toMatch(new RegExp(`<li[^>]*>[\\s\\S]*checkbox[\\s\\S]*${tag}[\\s\\S]*</li>`));
      expect(survives(markdown)).toBe(true);
    },
  );
});

describe("typed text", () => {
  it.each([
    "<b>x</b>", "<script>alert(1)</script>", "2 * 3 * 4", "*x*", "_x_", "snake_case_name", "1. x", "12) x", "- x", "+ x", "# x",
    "> x", "`x`", "[a](javascript:x)", "a | b", "~~x~~", "&amp;", "C:\\dir\\*x", "---", "===", "```", "x < y > z", "![a](b)", "[ ] x", "a\\", "#",
  ])("shows %j as typed", (typed) => {
    expect(unescape(shown(writeMarkdown(doc(paragraph(text(typed))))))).toBe(`<p>${typed}</p>`);
  });
  it("stays literal after a line break and in lists and tables", () => {
    const broken = doc(paragraph(text("a"), { type: "hardBreak" }, text("---"), { type: "hardBreak" }, text("- b")));
    expect(shown(writeMarkdown(broken)).replace(/\n/g, "")).toBe("<p>a<br/>---<br/>- b</p>");
    const list = doc({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("1. x"))] }] });
    expect(shown(writeMarkdown(list)).replace(/\n/g, "")).toBe("<ul><li>1. x</li></ul>");
    const cell = (type: string, value: string) => ({ type, content: [paragraph(text(value))] });
    const table = doc({
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", "a | b")] },
        { type: "tableRow", content: [cell("tableCell", "c | d")] },
      ],
    });
    expect(shown(writeMarkdown(table))).toMatch(/<th[^>]*>a \| b<\/th>[\s\S]*<td[^>]*>c \| d<\/td>/);
  });
  it("drops empty lines instead of writing them as codes", () => {
    expect(writeMarkdown(doc(paragraph(text("a")), { type: "paragraph" }, { type: "paragraph" }, paragraph(text("b"))))).toMatch(/^a\n+b$/);
    expect(writeMarkdown(doc({ type: "paragraph" }))).toBe("");
  });
});

describe("pasted text", () => {
  it("is read as Markdown only if it has formatting", () => {
    expect(readFormatted("- a\n- b")?.content?.[0]?.type).toBe("bulletList");
    expect(readFormatted("Some **bold** text")).not.toBeNull();
    expect(readFormatted("One\nTwo\n\n2 * 3 * 4 snake_case_name")).toBeNull();
    expect(readFormatted("![a](https://example.com/b.png)")).toBeNull();
  });
});

describe("imported text", () => {
  it("opens in the editor when it came from Plane", () => {
    const { text: markdown } = toMarkdown(
      '<h2>Plan</h2><p>Do <strong>this</strong> &amp; <a href="https://example.com/a_b">that</a><br>then 1. rest</p><ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul><pre><code>x &lt; y</code></pre><blockquote><p>q</p></blockquote><table><tbody><tr><th>h</th></tr><tr><td>c</td></tr></tbody></table>',
      () => undefined,
    );
    expect(markdown).toContain("## Plan");
    expect(survives(markdown)).toBe(true);
  });
  it("opens in the editor when it came from Jira", () => {
    const { text: markdown } = wikiToMarkdown(
      "h2. Plan\n\nDo *this* and _that_, see [the spec|https://example.com/a_b].\n\n* a\n** b\n# one\n# two\n\n{code:js}\nx < y\n{code}\n\n||h||i||\n|c|d|\n\n{quote}q{quote}",
      () => undefined,
    );
    expect(markdown).toContain("## Plan");
    expect(survives(markdown)).toBe(true);
  });
});

it("round trips inline task images without allowing remote images", () => {
  const path = "/attachments/0aa6346f-90b1-4b2c-9813-819d616cc93c";
  const source = `Before ![Screenshot](${path}) after`;
  expect(survives(source)).toBe(true);
  expect(again(source)).toBe(source);
  expect(shown(source)).not.toContain("<img");
  expect(survives(`![logo](https://tracker.test${path})`)).toBe(false);
});
