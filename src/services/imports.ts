import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { boards, columns, comments, imports, labels, memberships, taskAssignees, taskLabels, tasks, users } from "@/lib/db/schema";
import { ACCENTS, PRIORITIES } from "@/lib/roles";
import { listColumns, listLabels, newBoardInput } from "./boards";
import { UserError } from "./errors";
import { labelsKey, takeTurns } from "./ordering";
import { requireAdmin } from "./workspaces";

/** Postgres cannot store a NUL character. */
const clean = (value: string): string => value.replaceAll("\0", "").trim();
const short = (max: number) => z.string().transform((value) => clean(value).slice(0, max).trim());
/** Drops empty names and repeats that differ only in case, keeping the first spelling. */
const distinct = (names: string[]): string[] => {
  const seen = new Set([""]);
  return names.filter((name) => !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()));
};
const date = z.iso.datetime().nullable();

export const startImportInput = z.object({
  fileName: short(255).pipe(z.string().min(1)),
  board: z.union([z.object({ id: z.uuid() }), newBoardInput]),
  /** Each status goes to an existing column, or to a new column with this name. */
  statuses: z
    .array(z.object({ name: z.string(), column: z.union([z.object({ id: z.uuid() }), z.object({ name: z.string() })]) }))
    .min(1)
    .max(200),
  labels: z.array(z.string()).max(1000),
});
export const importTasksInput = z.object({
  importId: z.uuid(),
  tasks: z
    .array(
      z.object({
        key: z.string().transform(clean).pipe(z.string().min(1).max(100)),
        title: short(500).transform((title) => title || "Untitled"),
        description: short(100_000),
        columnId: z.uuid(),
        priority: z.enum(PRIORITIES),
        assigneeIds: z.array(z.uuid()).max(200),
        dueDate: z.iso.date().nullable(),
        archived: z.boolean(),
        createdAt: date,
        labelIds: z.array(z.uuid()).max(100),
        comments: z.array(z.object({ author: short(200), body: short(20_000), createdAt: date })).max(5000),
      }),
    )
    .min(1)
    .max(100),
});
export const importInput = z.object({ importId: z.uuid() });

export interface StartedImport {
  id: string;
  boardKey: string;
  columns: Record<string, string>;
  labels: Record<string, string>;
}
export interface PastImport {
  id: string;
  fileName: string;
  boardKey: string;
  boardName: string;
  author: string;
  createdAt: Date;
  tasks: number;
}

export function listImports({ db, workspace }: WorkspaceContext): Promise<PastImport[]> {
  return db
    .select({
      id: imports.id,
      fileName: imports.fileName,
      boardKey: boards.key,
      boardName: boards.name,
      author: sql<string>`coalesce(nullif(${users.name}, ''), 'Former member')`,
      createdAt: imports.createdAt,
      tasks: sql<number>`(
        select count(*)::int from tasks t where t.workspace_id = ${imports.workspaceId} and t.import_id = ${imports.id})`,
    })
    .from(imports)
    .innerJoin(boards, and(eq(boards.workspaceId, imports.workspaceId), eq(boards.id, imports.boardId)))
    .leftJoin(users, eq(users.id, imports.createdBy))
    .where(
      and(
        eq(imports.workspaceId, workspace.id),
        // Leaves out repeats that found nothing new to add.
        sql`exists (select 1 from tasks t where t.workspace_id = ${imports.workspaceId} and t.import_id = ${imports.id})`,
      ),
    )
    .orderBy(desc(imports.createdAt));
}

async function targetBoard(
  ctx: WorkspaceContext,
  board: z.infer<typeof startImportInput>["board"],
): Promise<{ id: string; key: string }> {
  const workspaceId = ctx.workspace.id;
  if ("id" in board) {
    const [found] = await ctx.db
      .select({ id: boards.id, key: boards.key })
      .from(boards)
      .where(and(eq(boards.workspaceId, workspaceId), eq(boards.id, board.id)));
    if (!found) throw new UserError("That board no longer exists. Choose another one.");
    return found;
  }
  await takeTurns(ctx.db, workspaceId);
  const [last] = await ctx.db
    .select({ position: boards.position })
    .from(boards)
    .where(eq(boards.workspaceId, workspaceId))
    .orderBy(desc(boards.position))
    .limit(1);
  const [created] = await ctx.db
    .insert(boards)
    .values({ ...board, workspaceId, position: generateKeyBetween(last?.position ?? null, null) })
    .returning({ id: boards.id, key: boards.key });
  return created!;
}

/** Prepares the board, columns and labels, and says where each status and label ended up. */
export async function startImport(ctx: WorkspaceContext, input: z.infer<typeof startImportInput>): Promise<StartedImport> {
  requireAdmin(ctx);
  const { db } = ctx;
  const workspaceId = ctx.workspace.id;
  const board = await targetBoard(ctx, input.board);
  await takeTurns(db, board.id);

  const existing = await listColumns(ctx, board.id);
  const columnName = (name: string) => clean(name).slice(0, 50).trim() || "No status";
  const wanted = input.statuses.flatMap(({ column }) => ("name" in column ? columnName(column.name) : []));
  const byName = new Map(existing.map(({ id, name }) => [name.toLowerCase(), id]));
  const missing = distinct(wanted).filter((name) => !byName.has(name.toLowerCase()));
  if (missing.length) {
    const [last] = await db
      .select({ position: sql<string | null>`max(${columns.position})` })
      .from(columns)
      .where(and(eq(columns.workspaceId, workspaceId), eq(columns.boardId, board.id)));
    const positions = generateNKeysBetween(last?.position ?? null, null, missing.length);
    const added = await db
      .insert(columns)
      .values(missing.map((name, i) => ({ workspaceId, boardId: board.id, name, position: positions[i]! })))
      .returning({ id: columns.id, name: columns.name });
    for (const { id, name } of added) byName.set(name.toLowerCase(), id);
  }
  const columnIds = Object.fromEntries(
    input.statuses.map(({ name, column }) => {
      if ("name" in column) return [name, byName.get(columnName(column.name).toLowerCase())!];
      if (!existing.some(({ id }) => id === column.id)) {
        throw new UserError("A column you chose no longer exists. Refresh and choose the file again.");
      }
      return [name, column.id];
    }),
  );

  await takeTurns(db, labelsKey(workspaceId));
  const labelName = (name: string) => clean(name).slice(0, 40).trim();
  const known = new Map((await listLabels(ctx)).map(({ id, name }) => [name.toLowerCase(), id]));
  const fresh = distinct(input.labels.map(labelName)).filter((name) => !known.has(name.toLowerCase()));
  if (fresh.length) {
    const added = await db
      .insert(labels)
      .values(fresh.map((name, i) => ({ workspaceId, name, color: ACCENTS[i % ACCENTS.length]! })))
      .returning({ id: labels.id, name: labels.name });
    for (const { id, name } of added) known.set(name.toLowerCase(), id);
  }
  const labelIds = Object.fromEntries(
    input.labels.flatMap((name) => {
      const id = known.get(labelName(name).toLowerCase());
      return id ? [[name, id]] : [];
    }),
  );

  const [run] = await db
    .insert(imports)
    .values({ workspaceId, boardId: board.id, fileName: input.fileName, createdBy: ctx.userId })
    .returning({ id: imports.id });
  return { id: run!.id, boardKey: board.key, columns: columnIds, labels: labelIds };
}

/**
 * Adds one batch and returns how many tasks this import has added so far. Tasks already on the board are
 * skipped, so retrying is safe even when the first attempt succeeded and only its answer was lost.
 */
export async function importTasks(ctx: WorkspaceContext, input: z.infer<typeof importTasksInput>): Promise<number> {
  requireAdmin(ctx);
  const { db } = ctx;
  const workspaceId = ctx.workspace.id;
  const find = () =>
    db
      .select({ boardId: imports.boardId, boardKey: boards.key })
      .from(imports)
      .innerJoin(boards, and(eq(boards.workspaceId, imports.workspaceId), eq(boards.id, imports.boardId)))
      .where(and(eq(imports.workspaceId, workspaceId), eq(imports.id, input.importId)));
  const [found] = await find();
  if (found) await takeTurns(db, found.boardId);
  // Read again: it may have been undone while waiting.
  const [run] = await find();
  if (!run) throw new UserError("This import was undone, or its board was deleted. Choose the file again to start over.");
  const { boardId } = run;

  const onBoard = and(eq(tasks.workspaceId, workspaceId), eq(tasks.boardId, boardId));
  const keys = input.tasks.map(({ key }) => key);
  const seen = new Set(
    (await db.select({ key: tasks.sourceId }).from(tasks).where(and(onBoard, inArray(tasks.sourceId, keys)))).map(({ key }) => key),
  );
  const incoming = input.tasks.filter(({ key }) => !seen.has(key) && seen.add(key));
  const total = async () =>
    (await db.select({ total: count() }).from(tasks).where(and(onBoard, eq(tasks.importId, input.importId))))[0]!.total;
  if (!incoming.length) return total();

  // WEB-42 stays WEB-42 when the board has the same key and the number is free.
  const originalNumber = (key: string) => {
    const digits = key.startsWith(`${run.boardKey}-`) ? key.slice(run.boardKey.length + 1) : "";
    return /^[1-9]\d{0,6}$/.test(digits) && Number(digits) <= 1_000_000 ? Number(digits) : 0;
  };
  const numbers = incoming.map(({ key }) => originalNumber(key)).filter(Boolean);
  const taken = new Set(
    numbers.length
      ? (await db.select({ number: tasks.number }).from(tasks).where(and(onBoard, inArray(tasks.number, numbers)))).map((t) => t.number)
      : [],
  );
  const members = new Set(
    (await db.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), sql`app.board_person(${boardId},${memberships.userId})`))).map(({ id }) => id),
  );
  const ends = await db
    .select({ columnId: tasks.columnId, position: sql<string>`max(${tasks.position})` })
    .from(tasks)
    .where(and(onBoard, isNull(tasks.archivedAt)))
    .groupBy(tasks.columnId);
  const last = new Map(ends.map(({ columnId, position }) => [columnId, position]));

  const rows = incoming.map((task) => {
    const position = generateKeyBetween(last.get(task.columnId) ?? null, null);
    last.set(task.columnId, position);
    const number = originalNumber(task.key);
    return {
      workspaceId,
      boardId,
      columnId: task.columnId,
      number: taken.has(number) ? 0 : number,
      title: task.title,
      description: task.description,
      priority: task.priority,
      dueDate: task.dueDate,
      position,
      archivedAt: task.archived ? new Date() : null,
      createdBy: ctx.userId,
      ...(task.createdAt && { createdAt: new Date(task.createdAt) }),
      importId: input.importId,
      sourceId: task.key,
    };
  });
  // Tasks keeping their number go first, so a counted number never lands on one of them.
  rows.sort((a, b) => Number(b.number > 0) - Number(a.number > 0));
  const added = await db.insert(tasks).values(rows).returning({ id: tasks.id, key: tasks.sourceId });
  const idOf = new Map(added.map(({ id, key }) => [key, id]));

  const assigned = incoming.flatMap(({ key, assigneeIds }) =>
    // Someone may have left the workspace since the preview.
    [...new Set(assigneeIds)].filter((id) => members.has(id)).map((userId) => ({ workspaceId, taskId: idOf.get(key)!, userId })),
  );
  if (assigned.length) {
    // Read by the notification trigger: an import must not email everyone about every old task.
    await db.execute(sql`select set_config('app.importing', 'on', true)`);
    await db.insert(taskAssignees).values(assigned);
  }

  const thread = incoming.flatMap(({ key, comments: all }) =>
    all.flatMap(({ author, body, createdAt }) =>
      body
        ? { workspaceId, taskId: idOf.get(key)!, authorId: null, authorName: author, body, ...(createdAt && { createdAt: new Date(createdAt) }) }
        : [],
    ),
  );
  for (let i = 0; i < thread.length; i += 1000) await db.insert(comments).values(thread.slice(i, i + 1000));

  if (incoming.some(({ labelIds }) => labelIds.length)) {
    await takeTurns(db, labelsKey(workspaceId));
    const usable = new Set((await listLabels(ctx)).map(({ id }) => id));
    const links = incoming.flatMap(({ key, labelIds }) =>
      [...new Set(labelIds)].filter((id) => usable.has(id)).map((labelId) => ({ workspaceId, taskId: idOf.get(key)!, labelId })),
    );
    if (links.length) await db.insert(taskLabels).values(links);
  }
  return total();
}

/** Deletes the import and every task it added, with their comments and files. */
export async function undoImport(ctx: WorkspaceContext, { importId }: z.infer<typeof importInput>): Promise<void> {
  requireAdmin(ctx);
  const where = and(eq(imports.workspaceId, ctx.workspace.id), eq(imports.id, importId));
  const [run] = await ctx.db.select({ boardId: imports.boardId }).from(imports).where(where);
  if (!run) throw new UserError("That import has already been undone.");
  await takeTurns(ctx.db, run.boardId);
  await ctx.db.delete(imports).where(where);
}
