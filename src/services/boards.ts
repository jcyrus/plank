import { requireBoardAdmin } from "./access";
import { and, asc, eq, sql } from "drizzle-orm";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { z } from "zod";
import type { Tx, WorkspaceContext } from "@/lib/db/tenant";
import { boards, columns, labels, taskAssignees, taskLabels, tasks } from "@/lib/db/schema";
import { type Accent, ACCENTS, type Priority } from "@/lib/roles";
import { constraintOf, UserError } from "./errors";
import { labelsKey, positionFor, takeTurns } from "./ordering";
import { requireAdmin } from "./workspaces";

const STARTING_COLUMNS = ["To do", "In progress", "Done"];

const boardName = z.string().trim().min(1, "Enter a board name.").max(80, "Use 80 characters or fewer.");
const columnName = z.string().trim().min(1, "Enter a column name.").max(50, "Use 50 characters or fewer.");
const neighbours = { aboveId: z.uuid().nullable(), belowId: z.uuid().nullable() };

export const newBoardInput = z.object({
  visibility: z.enum(["workspace", "restricted"]).optional(),
  name: boardName,
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "Use 2 to 10 letters or numbers for the key, starting with a letter."),
});
export const renameBoardInput = z.object({ boardId: z.uuid(), name: boardName });
export const moveBoardInput = z.object({ boardId: z.uuid(), direction: z.enum(["up", "down"]) });
export const deleteBoardInput = z.object({ boardId: z.uuid(), confirmation: z.string() });
export const newColumnInput = z.object({ boardId: z.uuid(), name: columnName });
export const renameColumnInput = z.object({ columnId: z.uuid(), name: columnName });
export const moveColumnInput = z.object({ columnId: z.uuid(), ...neighbours });
export const deleteColumnInput = z.object({ columnId: z.uuid(), destinationId: z.uuid().nullable() });
export const labelInput = z.object({
  name: z.string().trim().min(1, "Enter a label name.").max(40, "Use 40 characters or fewer."),
  color: z.enum(ACCENTS, "Choose a colour."),
});
export const editLabelInput = labelInput.extend({ labelId: z.uuid() });
export const deleteLabelInput = z.object({ labelId: z.uuid() });

export interface BoardSummary {
  visibility: "workspace" | "restricted";
  id: string;
  key: string;
  name: string;
}
export interface BoardColumn {
  id: string;
  name: string;
}
export interface Label {
  id: string;
  name: string;
  color: Accent;
}
export interface Person {
  id: string;
  name: string;
}
export interface TaskCard {
  id: string;
  number: number;
  title: string;
  columnId: string;
  priority: Priority;
  assigneeIds: string[];
  dueDate: string | null;
  labelIds: string[];
  comments: number;
  attachments: number;
  hasDescription: boolean;
}

export function listSidebarBoards({ db, workspace, userId }: WorkspaceContext) {
  return db
    .select({
      key: boards.key,
      name: boards.name,
      visibility: boards.visibility,
      canManage: sql<boolean>`app.board_role(${boards.id}) = 'admin'`,
      /** The person's own, which stay within reach after chat is turned off. Named in full: `id` alone would be the chat's. */
      hasChats: sql<boolean>`exists (select 1 from chats c where c.workspace_id = ${workspace.id} and c.user_id = ${userId} and c.board_id = boards.id)`,
    })
    .from(boards)
    .where(eq(boards.workspaceId, workspace.id))
    .orderBy(asc(boards.position));
}

export function listBoards({ db, workspace }: WorkspaceContext): Promise<BoardSummary[]> {
  return db
    .select({ id: boards.id, key: boards.key, name: boards.name, visibility: boards.visibility })
    .from(boards)
    .where(eq(boards.workspaceId, workspace.id))
    .orderBy(asc(boards.position));
}

export async function findBoard({ db, workspace }: WorkspaceContext, key: string): Promise<BoardSummary | null> {
  const [board] = await db
    .select({ id: boards.id, key: boards.key, name: boards.name, visibility: boards.visibility })
    .from(boards)
    .where(and(eq(boards.workspaceId, workspace.id), eq(boards.key, key)));
  return board ?? null;
}

export function listColumns({ db, workspace }: WorkspaceContext, boardId: string): Promise<BoardColumn[]> {
  return db
    .select({ id: columns.id, name: columns.name })
    .from(columns)
    .where(and(eq(columns.workspaceId, workspace.id), eq(columns.boardId, boardId)))
    .orderBy(asc(columns.position));
}

export function listLabels({ db, workspace }: WorkspaceContext): Promise<Label[]> {
  return db
    .select({ id: labels.id, name: labels.name, color: labels.color })
    .from(labels)
    .where(eq(labels.workspaceId, workspace.id))
    .orderBy(asc(sql`lower(${labels.name})`));
}

/** Everyone a task can be assigned to. */
export async function listPeople({ db }: WorkspaceContext, boardId: string): Promise<Person[]> {
  return (await db.execute<{ id: string; name: string }>(sql`select * from app.board_people(${boardId})`)).rows;
}

export function listCards({ db, workspace }: WorkspaceContext, boardId: string, archived = false): Promise<TaskCard[]> {
  return db
    .select({
      id: tasks.id,
      number: tasks.number,
      title: tasks.title,
      columnId: tasks.columnId,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      labelIds: sql<string[]>`array(
        select ${taskLabels.labelId} from ${taskLabels}
        where ${taskLabels.workspaceId} = ${tasks.workspaceId} and ${taskLabels.taskId} = ${tasks.id})`,
      assigneeIds: sql<string[]>`array(
        select ${taskAssignees.userId} from ${taskAssignees}
        where ${taskAssignees.workspaceId} = ${tasks.workspaceId} and ${taskAssignees.taskId} = ${tasks.id})`,
      // Names the outer table in full: drizzle writes ${tasks.id} as "id", which in here is the inner row's.
      comments: sql<number>`(
        select count(*)::int from comments c where c.workspace_id = tasks.workspace_id and c.task_id = tasks.id)`,
      // An upload in progress is visible to whoever started it, but is not a file yet.
      attachments: sql<number>`(
        select count(*)::int from attachments a
        where a.workspace_id = tasks.workspace_id and a.task_id = tasks.id and a.ready_at is not null)`,
      hasDescription: sql<boolean>`${tasks.description} <> ''`,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspace.id),
        eq(tasks.boardId, boardId),
        archived ? sql`${tasks.archivedAt} is not null` : sql`${tasks.archivedAt} is null`,
      ),
    )
    .orderBy(archived ? sql`${tasks.archivedAt} desc` : asc(tasks.position), asc(tasks.id));
}

// ---- Boards ----

const siblingBoards = (db: Tx, workspaceId: string) =>
  db
    .select({ id: boards.id, position: boards.position })
    .from(boards)
    .where(eq(boards.workspaceId, workspaceId))
    .orderBy(asc(boards.position));

export async function createBoard(ctx: WorkspaceContext, input: z.infer<typeof newBoardInput>): Promise<void> {
  requireAdmin(ctx);
  const workspaceId = ctx.workspace.id;
  await takeTurns(ctx.db, workspaceId);
  const last = (await siblingBoards(ctx.db, workspaceId)).at(-1);
  const [board] = await ctx.db
    .insert(boards)
    .values({ ...input, workspaceId, position: generateKeyBetween(last?.position ?? null, null) })
    .returning({ id: boards.id });
  const positions = generateNKeysBetween(null, null, STARTING_COLUMNS.length);
  await ctx.db.insert(columns).values(
    STARTING_COLUMNS.map((name, i) => ({ workspaceId, boardId: board!.id, name, position: positions[i]! })),
  );
}

export async function renameBoard(ctx: WorkspaceContext, input: z.infer<typeof renameBoardInput>): Promise<void> {
  await requireBoardAdmin(ctx, input.boardId);
  await ctx.db
    .update(boards)
    .set({ name: input.name })
    .where(and(eq(boards.workspaceId, ctx.workspace.id), eq(boards.id, input.boardId)));
}

export async function moveBoard(ctx: WorkspaceContext, input: z.infer<typeof moveBoardInput>): Promise<void> {
  requireAdmin(ctx);
  await takeTurns(ctx.db, ctx.workspace.id);
  const siblings = await siblingBoards(ctx.db, ctx.workspace.id);
  const index = siblings.findIndex(({ id }) => id === input.boardId);
  const other = siblings[index + (input.direction === "up" ? -1 : 1)];
  if (index < 0 || !other) return;
  const position = positionFor(siblings, input.boardId, {
    aboveId: input.direction === "down" ? other.id : null,
    belowId: input.direction === "up" ? other.id : null,
  });
  await ctx.db.update(boards).set({ position }).where(eq(boards.id, input.boardId));
}

export async function deleteBoard(ctx: WorkspaceContext, input: z.infer<typeof deleteBoardInput>): Promise<void> {
  requireAdmin(ctx);
  const { db, workspace } = ctx;
  const where = and(eq(boards.workspaceId, workspace.id), eq(boards.id, input.boardId));
  const [board] = await db.select({ key: boards.key }).from(boards).where(where);
  if (!board) throw new UserError("That board has already been deleted.");
  if (input.confirmation.trim().toUpperCase() !== board.key) throw new UserError(`Type ${board.key} to confirm.`);
  await takeTurns(db, input.boardId);
  await db.delete(boards).where(where);
}

// ---- Columns ----

const siblingColumns = (db: Tx, workspaceId: string, boardId: string) =>
  db
    .select({ id: columns.id, position: columns.position })
    .from(columns)
    .where(and(eq(columns.workspaceId, workspaceId), eq(columns.boardId, boardId)))
    .orderBy(asc(columns.position));

export async function columnBoard({ db, workspace }: WorkspaceContext, columnId: string): Promise<string> {
  const [column] = await db
    .select({ boardId: columns.boardId })
    .from(columns)
    .where(and(eq(columns.workspaceId, workspace.id), eq(columns.id, columnId)));
  if (!column) throw new UserError("That column no longer exists. Refresh to see the current board.");
  return column.boardId;
}

export async function createColumn(ctx: WorkspaceContext, input: z.infer<typeof newColumnInput>): Promise<void> {
  await requireBoardAdmin(ctx, input.boardId);
  const workspaceId = ctx.workspace.id;
  await takeTurns(ctx.db, input.boardId);
  const last = (await siblingColumns(ctx.db, workspaceId, input.boardId)).at(-1);
  await ctx.db
    .insert(columns)
    .values({ ...input, workspaceId, position: generateKeyBetween(last?.position ?? null, null) });
}

export async function renameColumn(ctx: WorkspaceContext, input: z.infer<typeof renameColumnInput>): Promise<void> {
  await requireBoardAdmin(ctx, await columnBoard(ctx, input.columnId));
  await ctx.db
    .update(columns)
    .set({ name: input.name })
    .where(and(eq(columns.workspaceId, ctx.workspace.id), eq(columns.id, input.columnId)));
}

export async function moveColumn(ctx: WorkspaceContext, input: z.infer<typeof moveColumnInput>): Promise<void> {
  const boardId = await columnBoard(ctx, input.columnId);
  await requireBoardAdmin(ctx, boardId);
  await takeTurns(ctx.db, boardId);
  const position = positionFor(await siblingColumns(ctx.db, ctx.workspace.id, boardId), input.columnId, input);
  await ctx.db.update(columns).set({ position }).where(eq(columns.id, input.columnId));
}

/** Moves the column's tasks, archived ones included, to the end of another column, then deletes it. */
export async function deleteColumn(ctx: WorkspaceContext, input: z.infer<typeof deleteColumnInput>): Promise<void> {
  const { db, workspace } = ctx;
  const boardId = await columnBoard(ctx, input.columnId);
  await requireBoardAdmin(ctx,boardId);
  // Keeps tasks from arriving in the doomed column, and two deletions from removing the last two columns.
  await takeTurns(db, boardId);
  const siblings = await siblingColumns(db, workspace.id, boardId);
  if (siblings.length === 1) throw new UserError("A board needs at least one column.");

  const moving = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.columnId, input.columnId)))
    .orderBy(asc(tasks.position), asc(tasks.id));
  if (moving.length) {
    const { destinationId } = input;
    if (!destinationId || destinationId === input.columnId || !siblings.some(({ id }) => id === destinationId)) {
      throw new UserError("Choose which column its tasks should move to.");
    }
    const [last] = await db
      .select({ position: sql<string | null>`max(${tasks.position})` })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.columnId, destinationId)));
    const positions = generateNKeysBetween(last?.position ?? null, null, moving.length);
    const rows = JSON.stringify(moving.map(({ id }, i) => ({ id, position: positions[i] })));
    await db.execute(sql`
      update tasks t set column_id = ${destinationId}, position = m.position
      from jsonb_to_recordset(${rows}::jsonb) as m(id uuid, position text)
      where t.workspace_id = ${workspace.id} and t.id = m.id`);
  }
  await db.delete(columns).where(and(eq(columns.workspaceId, workspace.id), eq(columns.id, input.columnId)));
}

// ---- Labels ----

export async function createLabel(ctx: WorkspaceContext, input: z.infer<typeof labelInput>): Promise<void> {
  requireAdmin(ctx);
  await ctx.db.insert(labels).values({ ...input, workspaceId: ctx.workspace.id });
}

export async function editLabel(
  ctx: WorkspaceContext,
  { labelId, ...input }: z.infer<typeof editLabelInput>,
): Promise<void> {
  requireAdmin(ctx);
  await ctx.db
    .update(labels)
    .set(input)
    .where(and(eq(labels.workspaceId, ctx.workspace.id), eq(labels.id, labelId)));
}

export async function deleteLabel(ctx: WorkspaceContext, input: z.infer<typeof deleteLabelInput>): Promise<void> {
  requireAdmin(ctx);
  await takeTurns(ctx.db, labelsKey(ctx.workspace.id));
  await ctx.db.delete(labels).where(and(eq(labels.workspaceId, ctx.workspace.id), eq(labels.id, input.labelId)));
}

export function boardError(error: unknown): unknown {
  switch (constraintOf(error)) {
    case "boards_key_unique":
      return new UserError("Another board in this workspace uses that key. Choose a different one.");
    case "labels_name_unique":
      return new UserError("There is already a label with that name.");
    case "tasks_column_fk":
      return new UserError("That column was changed by someone else. Refresh and try again.");
    default:
      return error;
  }
}
