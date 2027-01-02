import { unified } from "unified";
import parse from "remark-parse";
import gfm from "remark-gfm";

const parser = unified().use(parse).use(gfm);
export const topics = [
  "Project overview",
  "Technology",
  "Business rules",
  "Workflow",
  "Development conventions",
  "Writing tasks",
];

/** Slice the original source so editing one section never serializes its neighbours. */
export function memorySections(text: string) {
  const root = parser.parse(text);
  const starts: number[] = [];
  let headed = false;
  for (const node of root.children) {
    const offset = node.position!.start.offset!;
    if (node.type === "heading" && node.depth <= 2 && /^#{1,2}\s/.test(text.slice(offset))) {
      starts.push(offset);
      headed = true;
    } else if (!headed && node.type === "list") {
      for (const item of node.children) {
        const start = item.position!.start.offset!;
        if (/^[-*+] +\*\*[^*\n]+:\*\*/.test(text.slice(start))) starts.push(start);
      }
    }
  }
  if (text && starts[0] !== 0) starts.unshift(0);
  return starts.map((start, i) => {
    const raw = text.slice(start, starts[i + 1]);
    const heading = /^(#{1,2}) +([^\n]+)/.exec(raw);
    const label = /^([-*+] +\*\*)([^*\n]+):\*\* */.exec(raw);
    const title = (heading?.[2] ?? label?.[2] ?? "Notes").trim();
    const body = raw.slice((heading ?? label)?.[0].length ?? 0).trim();
    return { raw, title, body, heading: heading?.[1], label: label?.[1] };
  });
}

export function insertNote(text: string, entry: string, index: number) {
  const parts = memorySections(text);
  const target = parts[index];
  if (!target) throw new Error("Unknown memory section");
  const body = target.raw.trimEnd();
  const space = /^[-*+] /.test(body.split("\n").at(-1)!) ? "\n" : "\n\n";
  target.raw = body + space + (/^[-*+] /.test(entry) ? entry : "- " + entry) + target.raw.slice(body.length);
  return parts.map((p) => p.raw).join("");
}

export function hasNote(text: string, entry: string) {
  const clean = (s: string) =>
    s
      .trim()
      .replace(/^[-*+] +/, "")
      .replaceAll("**", "")
      .replace(/\s+/g, " ")
      .toLowerCase();
  return text.split("\n").some((line) => clean(line) === clean(entry));
}
