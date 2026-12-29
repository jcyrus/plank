import { requireEditor, effectiveRole } from "./access";
import { and, asc, count, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { boards, columns, comments, labels, taskAssignees, taskLabels, tasks, users } from "@/lib/db/schema";
import { PRIORITIES, type Priority } from "@/lib/roles";
import { columnBoard } from "./boards";
import { constraintOf, UserError } from "./errors";
import { mentionsInput, notifyMentions } from "./notifications";
import { labelsKey, positionFor, takeTurns } from "./ordering";

const title = z.string().trim().min(1, "Enter a title.").max(500, "Use 500 characters or fewer.");
const commentBody = z.string().trim().min(1, "Write a comment first.").max(20_000, "Use 20,000 characters or fewer.");

const description = z.string().max(100_000, "Use 100,000 characters or fewer.");
const dueDate = z.iso.date("Enter a valid date.").nullable();

export const newTaskInput = z.object({ columnId: z.uuid(), title });
/** A new task with everything filled in at once. */
export const detailedTaskInput = newTaskInput.extend({
  description: description.optional(),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: dueDate.optional(),
  labelIds: z.array(z.uuid()).max(50, "Use 50 labels or fewer.").optional(),
  assigneeIds: z.array(z.uuid()).max(50, "Assign 50 people or fewer.").optional(),
});
export const moveTaskInput = z.object({
  taskId: z.uuid(),
  columnId: z.uuid(),
  aboveId: z.uuid().nullable(),
  belowId: z.uuid().nullable(),
  /** Set when undoing: the column it must still be in. */
  fromColumnId: z.uuid().optional(),
});
const taskFields = z.object({
  title: title.optional(),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: dueDate.optional(),
});
export const editTaskInput = taskFields.extend({
  taskId: z.uuid(),
  /** Set when undoing: the values it must still have. */
  expected: taskFields.optional(),
});
export const editDescriptionInput = z.object({
  taskId: z.uuid(),
  description,
  /** The version the edit started from. */
  version: z.int().positive(),
  mentions: mentionsInput,
});
export const assignInput = z.object({ taskId: z.uuid(), userId: z.uuid(), assigned: z.boolean() });
export const setLabelInput = z.object({ taskId: z.uuid(), labelId: z.uuid(), on: z.boolean() });
export const taskInput = z.object({ taskId: z.uuid() });
export const restoreTaskInput = taskInput.extend({
  aboveId: z.uuid().nullable().default(null),
  belowId: z.uuid().nullable().default(null),
});
export const newCommentInput = z.object({ taskId: z.uuid(), body: commentBody, mentions: mentionsInput });
export const editCommentInput = z.object({ commentId: z.uuid(), body: commentBody, mentions: mentionsInput });
export const deleteCommentInput = z.object({ commentId: z.uuid() });

export interface Comment {
  id: string;
  /** Null for an imported comment. */
  authorId: string | null;
  author: string;
  body: string;
  createdAt: Date;
  edited: boolean;
}
export interface TaskDetail {
  id: string;
  number: number;
  title: string;
  description: string;
  descriptionVersion: number;
  columnId: string;
  priority: Priority;
  assigneeIds: string[];
  dueDate: string | null;
  archived: boolean;
  labelIds: string[];
  comments: Comment[];
}

const GONE = "That task no longer exists. Refresh to see the current board.";
const CHANGED = "It has been changed again since, so it was left as it is.";

const thisTask = ({ workspace }: WorkspaceContext, taskId: string) =>
  and(eq(tasks.workspaceId, workspace.id), eq(tasks.id, taskId));

/** Applies one update and fails clearly if the task is gone, or no longer as `unchanged` says. */
async function updateTask(
  ctx: WorkspaceContext,
  taskId: string,
  values: Partial<typeof tasks.$inferInsert>,
  unchanged?: SQL,
): Promise<void> {
  const changed = await ctx.db
    .update(tasks)
    .set(values)
    .where(and(thisTask(ctx, taskId), unchanged))
    .returning({ id: tasks.id });
  if (changed.length) return;
  const [exists] = await ctx.db.select({ id: tasks.id }).from(tasks).where(thisTask(ctx, taskId));
  throw new UserError(exists ? CHANGED : GONE);
}

export async function loadTask(ctx: WorkspaceContext, boardId: string, number: number): Promise<TaskDetail | null> {
  return loadTaskPage(ctx, boardId, number);
}

/** Lock the active card until the write commits, including against a concurrent archive. */
export async function lockActiveTask(ctx: WorkspaceContext, boardId: string, number: number) {
  await requireEditor(ctx, sql`app.board_role(${boardId})`);
  const [task] = await ctx.db
    .select({ id: tasks.id, columnId: tasks.columnId, descriptionVersion: tasks.descriptionVersion, archivedAt: tasks.archivedAt })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, ctx.workspace.id), eq(tasks.boardId, boardId), eq(tasks.number, number)))
    .for("update");
  if (!task) throw new UserError("No such task on this board.");
  if (task.archivedAt) throw new UserError("Archived tasks are read-only.");
  return task;
}

export async function loadTaskPage(ctx: WorkspaceContext, boardId: string, number: number, page?: { offset: number; limit: number }) {
  const { db, workspace } = ctx;
  const [task] = await db
    .select({
      id: tasks.id,
      number: tasks.number,
      title: tasks.title,
      description: tasks.description,
      descriptionVersion: tasks.descriptionVersion,
      columnId: tasks.columnId,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      archived: sql<boolean>`${tasks.archivedAt} is not null`,
      labelIds: sql<string[]>`array(
        select ${taskLabels.labelId} from ${taskLabels}
        where ${taskLabels.workspaceId} = ${tasks.workspaceId} and ${taskLabels.taskId} = ${tasks.id})`,
      assigneeIds: sql<string[]>`array(
        select ${taskAssignees.userId} from ${taskAssignees}
        where ${taskAssignees.workspaceId} = ${tasks.workspaceId} and ${taskAssignees.taskId} = ${tasks.id})`,
    })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.boardId, boardId), eq(tasks.number, number)));
  if (!task) return null;
  const filter = and(eq(comments.workspaceId, workspace.id), eq(comments.taskId, task.id));
  const order = page ? desc : asc;
  const query = db
    .select({
      id: comments.id,
      authorId: comments.authorId,
      // The current name while they are a member; the name they commented under afterwards.
      author: sql<string>`coalesce(nullif(${users.name}, ''), ${comments.authorName})`,
      body: comments.body,
      createdAt: comments.createdAt,
      edited: sql<boolean>`${comments.editedAt} is not null`,
    })
    .from(comments)
    .leftJoin(users, eq(users.id, comments.authorId))
    .where(filter)
    .orderBy(order(comments.createdAt), order(comments.id));
  if (!page) return { ...task, comments: await query, total: undefined };
  const thread = await query.limit(page.limit).offset(page.offset);
  const [row] = await db.select({ total: count() }).from(comments).where(filter);
  return { ...task, comments: thread.reverse(), total: row!.total };
}

// Archived tasks keep a position that no live task is checked against, so they are left out.
const liveTasks = ({ db, workspace }: WorkspaceContext, columnId: string) =>
  db
    .select({ id: tasks.id, position: tasks.position })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.columnId, columnId), isNull(tasks.archivedAt)))
    .orderBy(asc(tasks.position));

export interface CreatedTask {
  /** Such as WEB-42. */
  key: string;
  boardKey: string;
  number: number;
}

/**
 * Adds a task to the end of a column. Fails before adding anything if a label or person cannot be used,
 * so nobody is told about a task that is missing part of what they asked for.
 */
export async function createTask(
  ctx: WorkspaceContext,
  { labelIds: chosenLabels = [], assigneeIds: chosenPeople = [], ...input }: z.infer<typeof detailedTaskInput>,
): Promise<CreatedTask> {
  const workspaceId = ctx.workspace.id;
  const [labelIds, assigneeIds] = [[...new Set(chosenLabels)], [...new Set(chosenPeople)]];
  const [column] = await ctx.db
    .select({ boardId: columns.boardId, key: boards.key })
    .from(columns)
    .innerJoin(boards, eq(boards.id, columns.boardId))
    .where(and(eq(columns.workspaceId, workspaceId), eq(columns.id, input.columnId)));
  if (!column) throw new UserError("That column no longer exists. Refresh to see the current board.");
  await requireEditor(ctx, sql`app.board_role(${column.boardId})`);
  await takeTurns(ctx.db, column.boardId);
  await checkPeople(ctx, column.boardId, assigneeIds);
  await checkLabels(ctx, labelIds);
  const last = (await liveTasks(ctx, input.columnId)).at(-1);
  const [task] = await ctx.db
    .insert(tasks)
    .values({
      ...input,
      workspaceId,
      boardId: column.boardId,
      position: generateKeyBetween(last?.position ?? null, null),
      createdBy: ctx.userId,
    })
    .returning({ id: tasks.id, number: tasks.number });
  const { id: taskId, number } = task!;
  if (assigneeIds.length) await ctx.db.insert(taskAssignees).values(assigneeIds.map((userId) => ({ workspaceId, taskId, userId })));
  if (labelIds.length) await ctx.db.insert(taskLabels).values(labelIds.map((labelId) => ({ workspaceId, taskId, labelId })));
  return { key: `${column.key}-${number}`, boardKey: column.key, number };
}

async function checkPeople({ db }: WorkspaceContext, boardId: string, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  const allowed = await db.execute(sql`select id from app.board_people(${boardId}) where id = any(${sql.param(userIds)}::uuid[])`);
  if (allowed.rows.length !== userIds.length) throw new UserError("Someone you chose cannot access this board.");
}

/** Also keeps the labels from being deleted meanwhile. Take the board's turn first, as imports and bulk edits do. */
async function checkLabels({ db, workspace }: WorkspaceContext, labelIds: string[]): Promise<void> {
  if (!labelIds.length) return;
  await takeTurns(db, labelsKey(workspace.id));
  const found = await db
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.workspaceId, workspace.id), inArray(labels.id, labelIds)));
  if (found.length !== labelIds.length) throw new UserError("A label you chose no longer exists.");
}

/** Changes one row, whatever the size of the column. */
export async function moveTask(ctx: WorkspaceContext, input: z.infer<typeof moveTaskInput>): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${input.taskId})`);
  await takeTurns(ctx.db, await columnBoard(ctx, input.columnId));
  const position = positionFor(await liveTasks(ctx, input.columnId), input.taskId, input);
  const { fromColumnId } = input;
  await updateTask(
    ctx,
    input.taskId,
    { columnId: input.columnId, position },
    fromColumnId ? eq(tasks.columnId, fromColumnId) : undefined,
  );
}

export async function editTask(
  ctx: WorkspaceContext,
  { taskId, expected = {}, ...changes }: z.infer<typeof editTaskInput>,
): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${taskId})`);
  if (!Object.values(changes).some((value) => value !== undefined)) return;
  const { title, priority, dueDate } = expected;
  await updateTask(
    ctx,
    taskId,
    changes,
    and(
      title === undefined ? undefined : eq(tasks.title, title),
      priority === undefined ? undefined : eq(tasks.priority, priority),
      dueDate === undefined ? undefined : dueDate === null ? isNull(tasks.dueDate) : eq(tasks.dueDate, dueDate),
    ),
  );
}

/** Returns false, saving nothing, if someone changed the description after this edit began. */
export async function editDescription(
  ctx: WorkspaceContext,
  { taskId, description, version, mentions }: z.infer<typeof editDescriptionInput>,
): Promise<boolean> {
  await requireEditor(ctx, sql`app.task_role(${taskId})`);
  const saved = await ctx.db
    .update(tasks)
    .set({ description, descriptionVersion: version + 1 })
    .where(and(thisTask(ctx, taskId), eq(tasks.descriptionVersion, version)))
    .returning({ id: tasks.id });
  if (saved.length) {
    await notifyMentions(ctx, { taskId, commentId: null, text: description, userIds: mentions });
    return true;
  }
  const [exists] = await ctx.db.select({ id: tasks.id }).from(tasks).where(thisTask(ctx, taskId));
  if (!exists) throw new UserError(GONE);
  return false;
}

/** Adds or removes one person, so two people changing assignees at once do not undo each other. */
export async function assign(
  ctx: WorkspaceContext,
  { taskId, userId, assigned }: z.infer<typeof assignInput>,
): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${taskId})`);
  const [task] = await ctx.db.select({ boardId: tasks.boardId }).from(tasks).where(thisTask(ctx, taskId));
  if (!task) throw new UserError(GONE);
  await takeTurns(ctx.db, task.boardId);
  if (assigned) {
    const allowed = await ctx.db.execute(sql`select 1 where app.task_person(${taskId}, ${userId})`);
    if (!allowed.rows.length) throw new UserError("That person cannot access this board.");
  }
  const row = { workspaceId: ctx.workspace.id, taskId, userId };
  if (assigned) await ctx.db.insert(taskAssignees).values(row).onConflictDoNothing();
  else {
    await ctx.db
      .delete(taskAssignees)
      .where(
        and(eq(taskAssignees.workspaceId, row.workspaceId), eq(taskAssignees.taskId, taskId), eq(taskAssignees.userId, userId)),
      );
  }
}

/** Adds or removes one label, for the same reason. */
export async function setLabel(ctx: WorkspaceContext, { taskId, labelId, on }: z.infer<typeof setLabelInput>): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${taskId})`);
  const { db, workspace } = ctx;
  await takeTurns(db, labelsKey(workspace.id));
  const row = { workspaceId: workspace.id, taskId, labelId };
  if (!on) {
    await db
      .delete(taskLabels)
      .where(and(eq(taskLabels.workspaceId, workspace.id), eq(taskLabels.taskId, taskId), eq(taskLabels.labelId, labelId)));
    return;
  }
  const [label] = await db
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.workspaceId, workspace.id), eq(labels.id, labelId)));
  // It may have been deleted while the menu was open.
  if (!label) return;
  await db.insert(taskLabels).values(row).onConflictDoNothing();
}

export async function archiveTask(ctx: WorkspaceContext, input: z.infer<typeof taskInput>): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${input.taskId})`);
  await updateTask(ctx, input.taskId, { archivedAt: new Date() });
}

/** Returns the task to its column: beside the tasks named, else at the end. */
export async function restoreTask(ctx: WorkspaceContext, input: z.input<typeof restoreTaskInput>): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${input.taskId})`);
  const find = () =>
    ctx.db
      .select({ boardId: tasks.boardId, columnId: tasks.columnId, archivedAt: tasks.archivedAt })
      .from(tasks)
      .where(thisTask(ctx, input.taskId));
  const [found] = await find();
  if (found) await takeTurns(ctx.db, found.boardId);
  // Read again: its column may have been deleted, and the task moved, while waiting.
  const [task] = await find();
  if (!task) throw new UserError(GONE);
  // Someone else already restored it, and may have moved it.
  if (!task.archivedAt) return;
  const { aboveId = null, belowId = null } = input;
  const position = positionFor(await liveTasks(ctx, task.columnId), input.taskId, { aboveId, belowId });
  await updateTask(ctx, input.taskId, { archivedAt: null, position });
}

export async function deleteTask(ctx: WorkspaceContext, input: z.infer<typeof taskInput>): Promise<void> {
  if ((await effectiveRole(ctx, sql`app.task_role(${input.taskId})`)) !== "admin") {
    throw new UserError("Only board admins can delete tasks. You can archive it instead.");
  }
  await ctx.db.delete(tasks).where(thisTask(ctx, input.taskId));
}

export async function addComment(ctx: WorkspaceContext, input: z.infer<typeof newCommentInput>): Promise<void> {
  await requireEditor(ctx, sql`app.task_role(${input.taskId})`);
  const { mentions, ...values } = input;
  const [comment] = await ctx.db
    .insert(comments)
    .values({ ...values, workspaceId: ctx.workspace.id, authorId: ctx.userId })
    .returning({ id: comments.id });
  await notifyMentions(ctx, { taskId: input.taskId, commentId: comment!.id, text: input.body, userIds: mentions });
}

export async function editComment(ctx: WorkspaceContext, input: z.infer<typeof editCommentInput>): Promise<void> {
  await requireEditor(ctx, sql`(select app.task_role(task_id) from comments where id=${input.commentId})`);
  const changed = await ctx.db
    .update(comments)
    .set({ body: input.body, editedAt: new Date() })
    .where(
      and(
        eq(comments.workspaceId, ctx.workspace.id),
        eq(comments.id, input.commentId),
        eq(comments.authorId, ctx.userId),
      ),
    )
    .returning({ taskId: comments.taskId });
  if (!changed[0]) throw new UserError("You can edit only your own comments.");
  const { taskId } = changed[0];
  await notifyMentions(ctx, { taskId, commentId: input.commentId, text: input.body, userIds: input.mentions });
}

export async function deleteComment(ctx: WorkspaceContext, input: z.infer<typeof deleteCommentInput>): Promise<void> {
  await requireEditor(ctx, sql`(select app.task_role(task_id) from comments where id=${input.commentId})`);
  const removed = await ctx.db
    .delete(comments)
    .where(and(eq(comments.workspaceId, ctx.workspace.id),eq(comments.id, input.commentId)))
    .returning({ id: comments.id });
  if (!removed.length) throw new UserError("That comment is already gone, or is not yours to delete.");
}

export function taskError(error: unknown): unknown {
  switch (constraintOf(error)) {
    case "task_assignees_member_fk":
      return new UserError("That person is no longer in this workspace.");
    case "tasks_column_fk":
      return new UserError("That column is not on this board any more. Refresh and try again.");
    case "comments_task_fk":
    case "task_labels_task_fk":
    case "task_assignees_task_fk":
      return new UserError(GONE);
    default:
      return error;
  }
}
