import { and, count, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { boards, memberships, notifications, tasks, users } from "@/lib/db/schema";
import type { NotificationKind } from "@/lib/roles";

/** People picked from the @ menu while writing. */
export const mentionsInput = z.array(z.uuid()).max(20).default([]);

export interface Notification {
  id: string;
  kind: NotificationKind;
  actor: string;
  boardKey: string;
  taskNumber: number;
  taskTitle: string;
  createdAt: Date;
  read: boolean;
}

/** RLS limits every query here to the signed-in person's own notifications; this narrows to the workspace. */
const mine = ({ workspace, userId }: WorkspaceContext) =>
  and(eq(notifications.workspaceId, workspace.id), eq(notifications.recipientId, userId));

export function listNotifications(ctx: WorkspaceContext): Promise<Notification[]> {
  return ctx.db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      actor: sql<string>`coalesce(nullif(${users.name}, ''), 'A former member')`,
      boardKey: boards.key,
      taskNumber: tasks.number,
      taskTitle: tasks.title,
      createdAt: notifications.createdAt,
      read: sql<boolean>`${notifications.readAt} is not null`,
    })
    .from(notifications)
    .innerJoin(tasks, and(eq(tasks.workspaceId, notifications.workspaceId), eq(tasks.id, notifications.taskId)))
    .innerJoin(boards, and(eq(boards.workspaceId, tasks.workspaceId), eq(boards.id, tasks.boardId)))
    .leftJoin(users, eq(users.id, notifications.actorId))
    .where(mine(ctx))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(100);
}

export async function countUnread(ctx: WorkspaceContext, taskId?: string): Promise<number> {
  const [row] = await ctx.db
    .select({ unread: count() })
    .from(notifications)
    .where(and(mine(ctx), isNull(notifications.readAt), taskId ? eq(notifications.taskId, taskId) : undefined));
  return row?.unread ?? 0;
}

export const markReadInput = z.object({ taskId: z.uuid().optional() });

/** Marks one task's notifications read, or all of them. */
export async function markRead(ctx: WorkspaceContext, { taskId }: z.infer<typeof markReadInput>): Promise<void> {
  await ctx.db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(mine(ctx), isNull(notifications.readAt), taskId ? eq(notifications.taskId, taskId) : undefined));
}

/** Whether the text has "@name" as a whole, so "@Annabel" does not count as "@Ann". */
const names = (text: string, name: string): boolean =>
  text.split(`@${name}`).slice(1).some((rest) => !/^[\p{L}\p{N}]/u.test(rest));

/** Notifies the people picked, if they are members and their names are still in the text. */
export async function notifyMentions(
  ctx: WorkspaceContext,
  { taskId, commentId, text, userIds }: { taskId: string; commentId: string | null; text: string; userIds: string[] },
): Promise<void> {
  if (!userIds.length) return;
  const people = await ctx.db
    .select({ id: users.id, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.workspaceId, ctx.workspace.id),
        inArray(memberships.userId, userIds),
        ne(memberships.userId, ctx.userId),
      ),
    );
  for (const { id } of people.filter(({ name }) => name && names(text, name))) {
    // Written out because plank_app may insert only these columns.
    await ctx.db.execute(sql`
      insert into notifications (workspace_id, recipient_id, actor_id, kind, task_id, comment_id)
      values (${ctx.workspace.id}, ${id}, ${ctx.userId}, 'mentioned', ${taskId}, ${commentId})`);
  }
}
