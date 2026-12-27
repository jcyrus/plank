import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { labels, taskAssignees, taskLabels, tasks } from "@/lib/db/schema";
import { PRIORITIES } from "@/lib/roles";
import { UserError } from "./errors";
import { labelsKey, type Neighbours, takeTurns } from "./ordering";
import { requireEditor } from "./access";

/** The same changes as one task can have, except for its title. */
const place = { aboveId: z.uuid().nullable(), belowId: z.uuid().nullable() };
const change = z.union([
  z.strictObject({ priority: z.enum(PRIORITIES) }),
  z.strictObject({ dueDate: z.iso.date("Enter a valid date.").nullable() }),
  z.strictObject({ columnId: z.uuid(), ...place }),
  z.strictObject({ userId: z.uuid(), assigned: z.boolean() }),
  z.strictObject({ labelId: z.uuid(), on: z.boolean() }),
  z.strictObject({ archived: z.literal(true) }),
  z.strictObject({ archived: z.literal(false), ...place }),
]);
const MAX = 1000;
export const editTasksInput = z.object({
  boardId: z.uuid(),
  edits: z
    .array(
      z.object({
        /** Tasks that move keep this order. */
        taskIds: z.array(z.uuid()).min(1),
        change,
        /** The change this takes back. Tasks that have been changed again since are left alone. */
        undoing: change.optional(),
      }),
    )
    .min(1)
    .refine((edits) => edits.reduce((sum, { taskIds }) => sum + taskIds.length, 0) <= MAX, `Change ${MAX} tasks or fewer at a time.`),
});
type Edit = z.infer<typeof editTasksInput>["edits"][number];

/**
 * Changes many tasks of one board, all or none. Returns how many were left alone because someone had
 * changed them again, which happens only when undoing.
 */
export async function editTasks(ctx: WorkspaceContext, { boardId, edits }: z.infer<typeof editTasksInput>): Promise<number> {
  await requireEditor(ctx, sql`app.board_role(${boardId})`, "Those tasks no longer exist on this board.");
  // Several rows are touched at once, so everyone doing that takes turns, or they could deadlock.
  await takeTurns(ctx.db, boardId);
  if (edits.some((edit) => "labelId" in edit.change)) await takeTurns(ctx.db, labelsKey(ctx.workspace.id));
  let done = 0;
  let skipped = 0;
  for (const edit of edits) {
    const count = await apply(ctx, boardId, edit);
    done += count;
    if (edit.undoing) skipped += new Set(edit.taskIds).size - count;
  }
  if (!done) {
    throw new UserError(
      skipped
        ? "They have been changed again since, so they were left as they are."
        : "Those tasks no longer exist. Refresh to see the current board.",
    );
  }
  return skipped;
}

/** Returns how many tasks now are as the change says. */
async function apply(ctx: WorkspaceContext, boardId: string, { taskIds, change, undoing }: Edit): Promise<number> {
  const { db, workspace } = ctx;
  const chosen = and(eq(tasks.workspaceId, workspace.id), eq(tasks.boardId, boardId), inArray(tasks.id, taskIds));
  const existing = async () => (await db.select({ id: tasks.id }).from(tasks).where(chosen)).map(({ id }) => id);

  if ("priority" in change || "dueDate" in change) {
    let unchanged;
    if (undoing && "priority" in undoing) unchanged = eq(tasks.priority, undoing.priority);
    if (undoing && "dueDate" in undoing) unchanged = undoing.dueDate === null ? isNull(tasks.dueDate) : eq(tasks.dueDate, undoing.dueDate);
    return (await db.update(tasks).set(change).where(and(chosen, unchanged)).returning({ id: tasks.id })).length;
  }
  if ("userId" in change) {
    const { userId, assigned } = change;
    const ids = await existing();
    if (!ids.length) return 0;
    if (assigned) {
      const rows = ids.map((taskId) => ({ workspaceId: workspace.id, taskId, userId }));
      await db.insert(taskAssignees).values(rows).onConflictDoNothing();
    } else {
      await db
        .delete(taskAssignees)
        .where(and(eq(taskAssignees.workspaceId, workspace.id), inArray(taskAssignees.taskId, ids), eq(taskAssignees.userId, userId)));
    }
    return ids.length;
  }
  if ("labelId" in change) {
    const { labelId, on } = change;
    const ids = await existing();
    if (!ids.length) return 0;
    if (!on) {
      await db
        .delete(taskLabels)
        .where(and(eq(taskLabels.workspaceId, workspace.id), inArray(taskLabels.taskId, ids), eq(taskLabels.labelId, labelId)));
      return ids.length;
    }
    const [label] = await db
      .select({ id: labels.id })
      .from(labels)
      .where(and(eq(labels.workspaceId, workspace.id), eq(labels.id, labelId)));
    if (!label) throw new UserError("That label no longer exists. Refresh to see the current ones.");
    await db.insert(taskLabels).values(ids.map((taskId) => ({ workspaceId: workspace.id, taskId, labelId }))).onConflictDoNothing();
    return ids.length;
  }
  if ("archived" in change && change.archived) {
    return (await db.update(tasks).set({ archivedAt: new Date() }).where(chosen).returning({ id: tasks.id })).length;
  }

  // What is left puts tasks in a place: a move, or bringing archived ones back.
  const from = undoing && "columnId" in undoing ? eq(tasks.columnId, undoing.columnId) : undefined;
  const found = new Map(
    (
      await db
        .select({ id: tasks.id, columnId: tasks.columnId, archivedAt: tasks.archivedAt })
        .from(tasks)
        .where(and(chosen, from))
    ).map((task) => [task.id, task]),
  );
  const ordered = [...new Set(taskIds)].filter((id) => found.has(id));
  if ("columnId" in change) {
    await put(ctx, ordered, change.columnId, change);
    return ordered.length;
  }
  // Someone else may have restored some, and then moved them. A deleted column's tasks went elsewhere.
  const archived = ordered.filter((id) => found.get(id)!.archivedAt);
  for (const columnId of new Set(archived.map((id) => found.get(id)!.columnId))) {
    await put(ctx, archived.filter((id) => found.get(id)!.columnId === columnId), columnId, change);
  }
  return ordered.length;
}

/** Puts live or archived tasks into a column, together and in this order, beside the neighbours named or at the end. */
async function put({ db, workspace }: WorkspaceContext, ids: string[], columnId: string, { aboveId, belowId }: Neighbours): Promise<void> {
  if (!ids.length) return;
  const column = await db
    .select({ id: tasks.id, position: tasks.position })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace.id), eq(tasks.columnId, columnId), isNull(tasks.archivedAt)))
    .orderBy(asc(tasks.position));
  const above = column.findIndex(({ id }) => id === aboveId);
  const below = column.findIndex(({ id }) => id === belowId);
  const index = above >= 0 ? above + 1 : below >= 0 ? below : column.length;
  // Between two keys in use, so that none can clash with a task that is about to leave its place.
  const positions = generateNKeysBetween(column[index - 1]?.position ?? null, column[index]?.position ?? null, ids.length);
  await db.execute(sql`
    update ${tasks} set column_id = ${columnId}, position = placed.position, archived_at = null
    from unnest(${sql.param(ids)}::uuid[], ${sql.param(positions)}::text[]) as placed (id, position)
    where ${tasks.workspaceId} = ${workspace.id} and ${tasks.id} = placed.id`);
}
