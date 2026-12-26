// Finished pieces are swapped for a numbered marker, so later rules leave them alone.
const OPEN = "\uE000";
const CLOSE = "\uE001";
const MARKER = /\uE000(\d+)\uE001/g;

type Kind = "blank" | "list" | "table" | "quote" | "heading" | "block" | "text";

const longestRun = (code: string): number => (code.match(/`+/g) ?? []).reduce((most, { length }) => Math.max(most, length), 0);
const fence = (code: string, language = ""): string => {
  const ticks = "`".repeat(Math.max(2, longestRun(code)) + 1);
  return `${ticks}${language}\n${code.replace(/^\n+|\s+$/g, "")}\n${ticks}`;
};
const codeSpan = (code: string): string => {
  const ticks = "`".repeat(longestRun(code) + 1);
  const pad = code.startsWith("`") || code.endsWith("`") ? " " : "";
  return ticks + pad + code + pad + ticks;
};
const address = (url: string): string => url.replace(/[\s()<>\\]/g, (character) => encodeURIComponent(character).replace("(", "%28").replace(")", "%29"));
const linkText = (text: string): string => text.replace(/[[\]\\]/g, "\\$&").replace(/^[+*_]+|[+*_]+$/g, "").trim();

/** Converts Jira's wiki markup, which is what its CSV export holds, to Markdown. */
export function wikiToMarkdown(source: string, nameOf: (userId: string) => string | undefined): { text: string; images: number } {
  let images = 0;
  const kept: string[] = [];
  const keep = (text: string): string => `${OPEN}${kept.push(text) - 1}${CLOSE}`;
  const restore = (text: string): string => text.replace(MARKER, (_, index: string) => restore(kept[Number(index)] ?? ""));

  function inline(text: string): string {
    return (
      text
        .replace(/\{color(?::[^{}\n]*)?\}|\{anchor(?::[^{}\n]*)?\}/g, "")
        // How Jira marks formatting that starts or ends inside a word.
        .replace(/\{([*_+-])\}/g, "$1")
        .replace(/\{\{((?:[^{}\n]|\{[^{}\n]*\})+)\}\}/g, (_, code: string) => keep(codeSpan(code)))
        .replace(/!(https?:\/\/[^!|\s]+)(?:\|[^!\n]*)?!/g, (_, url: string) => keep(`![Image](${address(url)})`))
        .replace(/!([^!|\n\s][^!|\n]*\.\w{2,5})(?:\|[^!\n]*)?!/g, () => {
          images++;
          return keep("*Image not imported*");
        })
        .replace(/\[~(?:accountid:)?([^[\]\n]+)\]/g, (_, id: string) => keep(`@${linkText(nameOf(id) ?? "someone")}`))
        .replace(/\[\^([^[\]\n]+)\]/g, (_, file: string) => keep(`*${linkText(file)}* (file not imported)`))
        .replace(/\[([^[\]\n]+)\]/g, (whole, content: string) => {
          const parts = content.split("|");
          const target = parts.findIndex((part, index) => index < 2 && /^(https?:\/\/|mailto:)\S/i.test(part.trim()));
          if (target < 0) return whole;
          const url = parts[target]!.trim();
          const label = target ? linkText(parts[0]!.replace(MARKER, (_, index: string) => kept[Number(index)] ?? "")) : "";
          return keep(`[${label || linkText(url)}](${address(url)})`);
        })
        .replace(/https?:\/\/[^\s|<>\uE000\uE001]+/g, (url) => {
          // Punctuation and formatting around an address are not part of it.
          const [end] = /[*_+.,;:!?)\]}]*$/.exec(url)!;
          return keep(url.slice(0, url.length - end.length)) + end;
        })
        // Two backslashes are a line break in Jira.
        .replace(/[ \t]*\\\\[ \t]*$/, "")
        .replace(/[ \t]*\\\\[ \t]+/g, () => keep("  \n"))
        .replace(/[<~]/g, "\\$&")
        .replace(/(^|[\s(])\+(?=\S)([^+\n]*[^\s+])\+(?![\w+])/g, "$1$2")
        .replace(/(^|[\s(])-(?=[^\s-])([^-\n]*[^\s-])-(?=$|[\s).,;:!?])/g, "$1~~$2~~")
        .replace(/(^|[^\w*\\])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])/g, "$1**$2**")
        .replace(/(^|[^\w*\\])\*([^\s*])\*(?![\w*])/g, "$1**$2**")
    );
  }
  /** Splits a table row whose links and code have already been set aside. */
  const cells = (row: string): string[] => {
    const parts = row.split(row.startsWith("||") ? "||" : "|").slice(1);
    if (!parts.at(-1)?.trim()) parts.pop();
    // Even inside code, a bar would end the cell.
    return parts.map((cell) => restore(cell).trim().replace(/ *\n/g, " ").replaceAll("|", "\\|"));
  };

  const lines = setBlocksAside(source.replace(/[\uE000\uE001]/g, "").replace(/\r\n?/g, "\n"), keep).split("\n");
  const out: string[] = [];
  let before = "blank" as Kind;
  let quoting = false;
  // The width of each open list level, which is how far the next one is indented.
  let widths: number[] = [];
  // Rows can be uneven. Markdown hides cells beyond the heading, so that grows with the widest row.
  let table = { at: 0, heading: [] as string[] };

  function push(kind: Kind, text: string): void {
    const prefix = quoting ? "> " : "";
    if (kind === "blank") {
      if (before !== "blank") out.push(prefix.trim());
      before = kind;
      return;
    }
    // A plain line after a list item belongs to that item, in Jira too.
    const joined = before === "blank" || (before === kind && kind !== "heading" && kind !== "block") || (before === "list" && (kind === "text" || kind === "block"));
    if (!joined) out.push(prefix.trim());
    else if (kind === "text" && out.length && before !== "blank") out[out.length - 1] += "  ";
    const inside = before === "list" && (kind === "text" || kind === "block");
    if (!inside && kind !== "list") widths = [];
    const indent = inside ? " ".repeat(widths.reduce((sum, width) => sum + width, 0)) : "";
    for (const line of text.split("\n")) out.push(prefix + indent + line);
    // Text or code that continues a list item leaves the list open.
    if (!inside) before = kind;
  }

  for (let index = 0; index < lines.length; index++) {
    let line = lines[index]!.replace(/\u00A0/g, " ").trimEnd();
    if (line.trim() === `${OPEN}quote${CLOSE}`) {
      if (!quoting) push("blank", "");
      else {
        if (before === "blank") out.pop();
        out.push("");
      }
      quoting = !quoting;
      before = "blank";
      widths = [];
      continue;
    }
    if (!line.trim()) {
      push("blank", "");
      continue;
    }
    if (/^\s*\|/.test(line)) {
      // A cell may hold line breaks: the row goes on until a line ends with a bar.
      while (!line.endsWith("|") && lines[index + 1]?.trim() && !/^\s*\|/.test(lines[index + 1]!)) line += ` ${lines[++index]!.trim()}`;
      const text = inline(line.trim());
      const heading = text.startsWith("||");
      const row = cells(text);
      if (before !== "table") {
        push("table", "");
        push("table", "");
        table = { at: out.length - 2, heading: heading ? row : [] };
      }
      const start = quoting ? "> " : "";
      if (row.length > table.heading.length || out[table.at] === start) {
        while (table.heading.length < row.length) table.heading.push("");
        out[table.at] = `${start}| ${table.heading.join(" | ")} |`;
        out[table.at + 1] = `${start}|${" --- |".repeat(table.heading.length)}`;
      }
      if (row !== table.heading) push("table", `| ${row.join(" | ")} |`);
      continue;
    }
    const heading = /^\s*h([1-6])\.\s*(.*)$/.exec(line);
    if (heading) {
      if (heading[2]) push("heading", `${"#".repeat(Number(heading[1]))} ${inline(heading[2])}`);
      continue;
    }
    if (/^\s*-{4,}$/.test(line)) {
      push("block", "---");
      continue;
    }
    const quote = /^\s*bq\.\s+(.*)$/.exec(line);
    if (quote) {
      push("quote", `> ${inline(quote[1]!)}`);
      continue;
    }
    const item = /^\s*([*#]+|-)\s+(.*)$/.exec(line);
    if (item) {
      const marker = item[1]!.endsWith("#") ? "1. " : "- ";
      // Jira allows starting at any depth. Markdown would read that as code.
      const depth = Math.min(item[1]!.length - 1, widths.length);
      widths = widths.slice(0, depth);
      const indent = " ".repeat(widths.reduce((sum, width) => sum + width, 0));
      widths.push(marker.length);
      push("list", `${indent}${marker}${inline(item[2]!)}`);
      continue;
    }
    if (new RegExp(`^\\s*${OPEN}block\\d+${CLOSE}\\s*$`).test(line)) {
      push("block", kept[Number(/\d+/.exec(line)![0])]!);
      continue;
    }
    // Under a line of text, Markdown would read these as marking a heading.
    push("text", inline(line.trim()).replace(/^(-+|=+)$/, "\\$1"));
  }
  const text = restore(out.join("\n"));
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), images };
}

/** Takes out code, which must stay as written, and puts quotes and panels on lines of their own. */
function setBlocksAside(source: string, keep: (text: string) => string): string {
  const opening = /\{(code|noformat)(?::([^{}\n]*))?\}/g;
  let result = "";
  let at = 0;
  for (let open = opening.exec(source); open; open = opening.exec(source)) {
    const end = `{${open[1]}}`;
    const close = source.indexOf(end, opening.lastIndex);
    if (close < 0) break;
    const language = open[1] === "code" ? /^[a-z][\w+#-]*$/i.exec(open[2]?.split("|")[0] ?? "")?.[0].toLowerCase() : "";
    const marker = keep(fence(source.slice(opening.lastIndex, close), language)).replace(OPEN, `${OPEN}block`);
    result += `${source.slice(at, open.index)}\n${marker}\n`;
    at = close + end.length;
    opening.lastIndex = at;
  }
  return (result + source.slice(at))
    .replace(/\{quote\}/g, `\n${OPEN}quote${CLOSE}\n`)
    .replace(/\{panel(?::([^{}\n]*))?\}/g, (_, options?: string) => {
      const title = /(?:^|\|)title=([^|]*)/.exec(options ?? "")?.[1]?.trim();
      return title ? `\n*${title}*\n` : "\n";
    });
}
