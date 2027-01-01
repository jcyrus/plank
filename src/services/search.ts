import { and, asc, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { boards, pages, tasks } from "@/lib/db/schema";

export interface FoundTask {
  id: string;
  boardKey: string;
  number: number;
  title: string;
  archived: boolean;
}

const LIMIT = 20;
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

const wordsIn = (text: string): string[] => text.trim().slice(0, 200).split(/\s+/).filter(Boolean).slice(0, 10);

/** Finds tasks by key (WEB-42 or just 42) or by words in the title, in any order. */
export async function searchTasks({ db, workspace }: WorkspaceContext, text: string, options: { board?: string; descriptions?: boolean } = {}): Promise<FoundTask[]> {
  const words = wordsIn(text);
  if (!words.length) return [];
  const key = words.length === 1 ? /^(?:([a-z][a-z0-9]*)-)?(\d{1,9})$/i.exec(words[0]!) : null;
  const byKey = key
    ? sql`(${tasks.number} = ${Number(key[2])} and ${key[1] ? sql`${boards.key} = ${key[1].toUpperCase()}` : sql`true`})`
    : sql`false`;
  const haystack = options.descriptions ? sql`concat_ws(' ', ${tasks.title}, ${tasks.description})` : sql`${tasks.title}`;
  const byTitle = and(...words.map((word) => sql`${haystack} ilike ${`%${escapeLike(word)}%`}`));
  const archived = sql<boolean>`${tasks.archivedAt} is not null`;
  return db
    .select({ id: tasks.id, boardKey: boards.key, number: tasks.number, title: tasks.title, archived })
    .from(tasks)
    .innerJoin(boards, and(eq(boards.workspaceId, tasks.workspaceId), eq(boards.id, tasks.boardId)))
    .where(and(eq(tasks.workspaceId, workspace.id), options.board ? eq(boards.key, options.board) : undefined, sql`(${byKey} or ${byTitle})`))
    .orderBy(...(key ? [desc(byKey)] : []), asc(archived), desc(tasks.createdAt), asc(tasks.id))
    .limit(LIMIT);
}

export interface FoundPage {
  id: string;
  boardKey: string;
  title: string;
}

/** Finds current knowledgebase pages by words in the title or text, those with a matching title first. */
export async function searchPages({ db, workspace }: WorkspaceContext, text: string, options: { board?: string; limit?: number } = {}): Promise<FoundPage[]> {
  const words = wordsIn(text);
  if (!words.length) return [];
  const holds = (haystack: SQL) => and(...words.map((word) => sql`${haystack} ilike ${`%${escapeLike(word)}%`}`))!;
  const byTitle = holds(sql`${pages.title}`);
  return db
    .select({ id: pages.id, boardKey: boards.key, title: pages.title })
    .from(pages)
    .innerJoin(boards, and(eq(boards.workspaceId, pages.workspaceId), eq(boards.id, pages.boardId)))
    .where(
      and(
        eq(pages.workspaceId, workspace.id),
        isNull(pages.archivedAt),
        options.board ? eq(boards.key, options.board) : undefined,
        holds(sql`concat_ws(' ', ${pages.title}, ${pages.body})`),
      ),
    )
    .orderBy(desc(sql`(${byTitle})`), desc(pages.updatedAt), asc(pages.id))
    .limit(options.limit ?? 10);
}
