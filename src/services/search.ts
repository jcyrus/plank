import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { boards, tasks } from "@/lib/db/schema";

export interface FoundTask {
  id: string;
  boardKey: string;
  number: number;
  title: string;
  archived: boolean;
}

const LIMIT = 20;
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/** Finds tasks by key (WEB-42 or just 42) or by words in the title, in any order. */
export async function searchTasks({ db, workspace }: WorkspaceContext, text: string, options: { board?: string; descriptions?: boolean } = {}): Promise<FoundTask[]> {
  const words = text.trim().slice(0, 200).split(/\s+/).filter(Boolean).slice(0, 10);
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
