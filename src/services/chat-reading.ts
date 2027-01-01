import type { WorkspaceContext } from "@/lib/db/tenant";
import type { Source } from "@/lib/drafts";
import { cellText, type TableData } from "@/lib/page-table";
import { chatReadsContent } from "./ai-usage";
import { peopleOn, safeName } from "./assistant-context";
import { type BoardSummary, listColumns, listLabels } from "./boards";
import { loadTable } from "./page-tables";
import { listPages, loadPage } from "./pages";
import { searchPages } from "./search";
import { loadTaskPage } from "./tasks";

/*
 * What the chat may read on one board once an admin allows it: descriptions, comments and the knowledgebase. Reading
 * happens as the person who asks, so they never learn more than they could look up themselves.
 */

/** Text can take more tokens than usual in some languages, so this errs on the high side. */
export const estimate = (text: string): number => Math.ceil(Buffer.byteLength(text) / 3);

/** For everything read for one answer, in tokens. */
export const READ_BUDGET = 10_000;
/** Less than this is not worth another read. It has room for the longest title. */
const LEAST = 600;
const COMMENTS = 10;
const PAGES_LISTED = 50;
const OFF = "Reading was turned off for this workspace.";
const FULL = "No room is left to read more for this answer. Answer from what you have, and say what you could not read.";

/** The start of a text that fits in so many bytes, without cutting a character in two. */
function fit(text: string, bytes: number): string {
  const whole = Buffer.from(text);
  if (whole.length <= bytes) return text;
  let end = Math.max(bytes, 0);
  // Bytes that start with 10 continue the character before them.
  while (end > 0 && (whole[end]! & 0xc0) === 0x80) end -= 1;
  return whole.subarray(0, end).toString();
}

/** Someone without a name is mentioned by address, which Plank wrote rather than the person. */
const withoutAddresses = (text: string): string => text.replace(/@[^\s@]+@[^\s@]+\.[\p{L}\p{N}-]+/gu, "@Unnamed person");

/** A table as Markdown, a form that models know well. */
function tableText({ columns, rows, people }: TableData): string {
  const named = people.map(({ id, name }) => ({ id, name: safeName(name) }));
  const line = (cells: string[]) => `| ${cells.map((cell) => cell.replace(/\s+/g, " ").replaceAll("|", "\\|")).join(" | ")} |`;
  return [
    line(columns.map(({ name }) => name)),
    line(columns.map(() => "---")),
    ...rows.map(({ cells }) => line(columns.map((column) => cellText(column, cells[column.id], named)))),
  ].join("\n");
}

export type Run = <T>(read: (ctx: WorkspaceContext) => Promise<T>) => Promise<T>;

export function createReader(run: Run, board: BoardSummary) {
  let left = READ_BUDGET;
  const sources: Source[] = [];
  const note = (source: Source, id: string): void => {
    if (!sources.some((one) => (one.kind === "task" ? one.key : one.id) === id)) sources.push(source);
  };
  /** Takes what fits out of the budget that all reads share. */
  const take = (text: string): string => {
    const taken = fit(text, left * 3);
    left -= estimate(taken);
    return taken;
  };
  let queue: Promise<unknown> = Promise.resolve();
  /** One read at a time, so that several asked for at once cannot spend the same budget. */
  const ifOn = <T>(read: (ctx: WorkspaceContext) => Promise<T>): Promise<T | string> => {
    const mine = queue.then((): string | Promise<T | string> => {
      if (left < LEAST) return FULL;
      // For the names of the fields around the text.
      left -= 50;
      return run(async (ctx) => ((await chatReadsContent(ctx)) ? read(ctx) : OFF));
    });
    queue = mine.catch(() => undefined);
    return mine;
  };

  return {
    sources,
    /** Tokens read so far. */
    spent: (): number => READ_BUDGET - left,

    getTask: (key: string) =>
      ifOn(async (ctx) => {
        const [, prefix, number] = /^\s*(?:([a-z][a-z0-9]*)-)?(\d{1,9})\s*$/i.exec(key) ?? [];
        const task = number && (!prefix || prefix.toUpperCase() === board.key) ? await loadTaskPage(ctx, board.id, Number(number), { offset: 0, limit: COMMENTS }) : null;
        if (!task) return `There is no task ${key.slice(0, 30)} on this board. Only tasks on ${board.key} can be read.`;
        const columns = await listColumns(ctx, board.id);
        const labels = await listLabels(ctx);
        const people = await peopleOn(ctx, board.id);
        const names = (items: { id: string; name: string }[], ids: string[]) => items.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
        const facts = {
          key: `${board.key}-${task.number}`,
          title: task.title,
          archived: task.archived,
          column: names(columns, [task.columnId])[0],
          priority: task.priority,
          due_date: task.dueDate,
          labels: names(labels, task.labelIds),
          assignees: names(people, task.assigneeIds),
        };
        take(JSON.stringify(facts));
        const description = take(withoutAddresses(task.description));
        // The newest comments matter most if not all of them fit.
        const comments: { author: string; date: string; text: string }[] = [];
        for (const { author, createdAt, body } of [...task.comments].reverse()) {
          if (left < 50) break;
          comments.unshift({ author: take(safeName(author)), date: createdAt.toISOString().slice(0, 10), text: take(withoutAddresses(body)) });
        }
        note({ kind: "task", key: facts.key, number: task.number, title: task.title }, facts.key);
        return {
          ...facts,
          description,
          ...(description.length < withoutAddresses(task.description).length ? { description_cut_short: true } : {}),
          comments,
          ...((task.total ?? 0) > comments.length ? { older_comments_not_shown: (task.total ?? 0) - comments.length } : {}),
        };
      }),

    searchPages: (query: string | undefined) =>
      ifOn(async (ctx) => {
        const all = await listPages(ctx, board.id);
        const words = query?.trim();
        const ids = words ? new Set((await searchPages(ctx, words, { board: board.key })).map(({ id }) => id)) : null;
        const found = (ids ? all.filter(({ id }) => ids.has(id)) : all).slice(0, PAGES_LISTED);
        const pages: { id: string; title: string; kind: string }[] = [];
        for (const { id, title, kind } of found) {
          const page = { id, title, kind };
          const size = estimate(JSON.stringify(page));
          if (size > left) break;
          left -= size;
          pages.push(page);
        }
        return { pages, pages_on_this_board: all.length };
      }),

    readPage: (id: string, from = 0) =>
      ifOn(async (ctx) => {
        const page = await loadPage(ctx, board.id, id);
        if (!page) return "There is no such page on this board. Use an ID from search_pages.";
        const whole = page.kind === "table" ? tableText(await loadTable(ctx, board.id, page.id)) : withoutAddresses(page.body);
        take(page.title);
        const text = take(whole.slice(from));
        const end = from + text.length;
        note({ kind: "page", id: page.id, title: page.title }, page.id);
        return {
          title: page.title,
          kind: page.kind,
          ...(page.archived ? { archived: true } : {}),
          updated: page.updatedAt.toISOString().slice(0, 10),
          text,
          ...(end < whole.length ? { cut_short: true, continue_from: end } : {}),
        };
      }),
  };
}
