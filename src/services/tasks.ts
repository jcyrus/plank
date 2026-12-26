import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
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

export const newTaskInput = z.object({ columnId: z.uuid(), title });
export const moveTaskInput = z.object({
  taskId: z.uuid(),
  columnId: z.uuid(),
  aboveId: z.uuid().nullable(),
  belowId: z.uuid().nullable(),
});
export const editTaskInput = z.object({
  taskId: z.uuid(),
  title: title.optional(),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: z.iso.date("Enter a valid date.").nullable().optional(),
});
export const editDescriptionInput = z.object({
  taskId: z.uuid(),
  description: z.string().max(100_000, "Use 100,000 characters or fewer."),
  /** The version the edit started from. */
  version: z.int().positive(),
  mentions: mentionsInput,
});
export const assignInput = z.object({ taskId: z.uuid(), userId: z.uuid(), assigned: z.boolean() });
export const setLabelsInput = z.object({ taskId: z.uuid(), labelIds: z.array(z.uuid()).max(50) });
export const taskInput = z.object({ taskId: z.uuid() });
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

function requireEditor({ role }: WorkspaceContext): void {
  if (role === "viewer") throw new UserError("Viewers can read tasks but not change them.");
}

const thisTask = ({ workspace }: WorkspaceContext, taskId: string) =>
  and(eq(tasks.workspaceId, workspace.id), eq(tasks.id, taskId));

/** Applies one update and fails clearly if the task is gone. */
async function updateTask(
  ctx: WorkspaceContext,
  taskId: string,
  values: Partial<typeof tasks.$inferInsert>,
): Promise<void> {
  const changed = await ctx.db.update(tasks).set(values).where(thisTask(ctx, taskId)).returning({ id: tasks.id });
  if (!changed.length) throw new UserError(GONE);
}

export async function loadTask(ctx: WorkspaceContext, boardId: string, number: number): Promise<TaskDetail | null> {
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
    })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.boardId, boardId), eq(tasks.number, number)));
  if (!task) return null;
  const attached = await db
    .select({ id: taskLabels.labelId })
    .from(taskLabels)
    .where(and(eq(taskLabels.workspaceId, workspace.id), eq(taskLabels.taskId, task.id)));
  const assigned = await db
    .select({ id: taskAssignees.userId })
    .from(taskAssignees)
    .where(and(eq(taskAssignees.workspaceId, workspace.id), eq(taskAssignees.taskId, task.id)));
  const thread = await db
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
    .where(and(eq(comments.workspaceId, workspace.id), eq(comments.taskId, task.id)))
    .orderBy(asc(comments.createdAt), asc(comments.id));
  return {
    ...task,
    assigneeIds: assigned.map(({ id }) => id),
    labelIds: attached.map(({ id }) => id),
    comments: thread,
  };
}

// Archived tasks keep a position that no live task is checked against, so they are left out.
const liveTasks = ({ db, workspace }: WorkspaceContext, columnId: string) =>
  db
    .select({ id: tasks.id, position: tasks.position })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.columnId, columnId), isNull(tasks.archivedAt)))
    .orderBy(asc(tasks.position));

/** Adds a task to the end of a column and returns its key, such as WEB-42. */
export async function createTask(ctx: WorkspaceContext, input: z.infer<typeof newTaskInput>): Promise<string> {
  requireEditor(ctx);
  const workspaceId = ctx.workspace.id;
  const [column] = await ctx.db
    .select({ boardId: columns.boardId, key: boards.key })
    .from(columns)
    .innerJoin(boards, eq(boards.id, columns.boardId))
    .where(and(eq(columns.workspaceId, workspaceId), eq(columns.id, input.columnId)));
  if (!column) throw new UserError("That column no longer exists. Refresh to see the current board.");
  await takeTurns(ctx.db, column.boardId);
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
    .returning({ number: tasks.number });
  return `${column.key}-${task!.number}`;
}

/** Changes one row, whatever the size of the column. */
export async function moveTask(ctx: WorkspaceContext, input: z.infer<typeof moveTaskInput>): Promise<void> {
  requireEditor(ctx);
  await takeTurns(ctx.db, await columnBoard(ctx, input.columnId));
  const position = positionFor(await liveTasks(ctx, input.columnId), input.taskId, input);
  await updateTask(ctx, input.taskId, { columnId: input.columnId, position });
}

export async function editTask(
  ctx: WorkspaceContext,
  { taskId, ...changes }: z.infer<typeof editTaskInput>,
): Promise<void> {
  requireEditor(ctx);
  if (Object.values(changes).some((value) => value !== undefined)) await updateTask(ctx, taskId, changes);
}

/** Returns false, saving nothing, if someone changed the description after this edit began. */
export async function editDescription(
  ctx: WorkspaceContext,
  { taskId, description, version, mentions }: z.infer<typeof editDescriptionInput>,
): Promise<boolean> {
  requireEditor(ctx);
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
  requireEditor(ctx);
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

export async function setLabels(ctx: WorkspaceContext, input: z.infer<typeof setLabelsInput>): Promise<void> {
  requireEditor(ctx);
  const { db, workspace } = ctx;
  await takeTurns(db, labelsKey(workspace.id));
  await db
    .delete(taskLabels)
    .where(and(eq(taskLabels.workspaceId, workspace.id), eq(taskLabels.taskId, input.taskId)));
  if (!input.labelIds.length) return;
  // Skips labels deleted while the menu was open.
  const existing = await db
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.workspaceId, workspace.id), inArray(labels.id, input.labelIds)));
  if (!existing.length) return;
  await db
    .insert(taskLabels)
    .values(existing.map(({ id }) => ({ workspaceId: workspace.id, taskId: input.taskId, labelId: id })))
    .onConflictDoNothing();
}

export async function archiveTask(ctx: WorkspaceContext, input: z.infer<typeof taskInput>): Promise<void> {
  requireEditor(ctx);
  await updateTask(ctx, input.taskId, { archivedAt: new Date() });
}

/** Returns the task to the end of its column. */
export async function restoreTask(ctx: WorkspaceContext, input: z.infer<typeof taskInput>): Promise<void> {
  requireEditor(ctx);
  const find = () =>
    ctx.db.select({ boardId: tasks.boardId, columnId: tasks.columnId }).from(tasks).where(thisTask(ctx, input.taskId));
  const [found] = await find();
  if (found) await takeTurns(ctx.db, found.boardId);
  // Read again: its column may have been deleted, and the task moved, while waiting.
  const [task] = await find();
  if (!task) throw new UserError(GONE);
  const siblings = (await liveTasks(ctx, task.columnId)).filter(({ id }) => id !== input.taskId);
  const position = generateKeyBetween(siblings.at(-1)?.position ?? null, null);
  await updateTask(ctx, input.taskId, { archivedAt: null, position });
}

export async function deleteTask(ctx: WorkspaceContext, input: z.infer<typeof taskInput>): Promise<void> {
  if (ctx.role !== "admin") throw new UserError("Only workspace admins can delete tasks. You can archive it instead.");
  await ctx.db.delete(tasks).where(thisTask(ctx, input.taskId));
}

export async function addComment(ctx: WorkspaceContext, input: z.infer<typeof newCommentInput>): Promise<void> {
  requireEditor(ctx);
  const { mentions, ...values } = input;
  const [comment] = await ctx.db
    .insert(comments)
    .values({ ...values, workspaceId: ctx.workspace.id, authorId: ctx.userId })
    .returning({ id: comments.id });
  await notifyMentions(ctx, { taskId: input.taskId, commentId: comment!.id, text: input.body, userIds: mentions });
}

export async function editComment(ctx: WorkspaceContext, input: z.infer<typeof editCommentInput>): Promise<void> {
  requireEditor(ctx);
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
  requireEditor(ctx);
  const removed = await ctx.db
    .delete(comments)
    .where(
      and(
        eq(comments.workspaceId, ctx.workspace.id),
        eq(comments.id, input.commentId),
        ctx.role === "admin" ? undefined : eq(comments.authorId, ctx.userId),
      ),
    )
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
