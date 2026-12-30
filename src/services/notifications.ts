import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { boards, notifications, tasks, users } from "@/lib/db/schema";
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

export function listNotifications(ctx: WorkspaceContext, { unreadOnly = false, limit = 100 } = {}): Promise<Notification[]> {
  return ctx.db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      actor: sql<string>`coalesce(nullif(${users.name}, ''), app.task_contact(${tasks.id}, ${notifications.actorId}), 'A former member')`,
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
    .where(and(mine(ctx), unreadOnly ? isNull(notifications.readAt) : undefined))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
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

/** Whether this person also wants new notifications by email. It covers all their workspaces. */
export async function wantsEmail({ db, userId }: WorkspaceContext): Promise<boolean> {
  const [row] = await db.select({ since: users.emailSince }).from(users).where(eq(users.id, userId));
  return Boolean(row?.since);
}

export const wantEmailInput = z.object({ on: z.boolean() });

/** Turning it on emails only what comes later, not what already waits in the inbox. */
export async function wantEmail({ db, userId }: WorkspaceContext, { on }: z.infer<typeof wantEmailInput>): Promise<void> {
  await db
    .update(users)
    .set({ emailSince: on ? sql`coalesce(${users.emailSince}, now())` : null })
    .where(eq(users.id, userId));
}

/** Whether the text has "@name" as a whole, so "@Annabel" does not count as "@Ann". */
const names = (text: string, name: string): boolean =>
  // The description editor may write "@Ann *B*" as "@Ann \*B\*", so the name is also looked for without escapes.
  [text, unescaped(text)].some((version) =>
    version.split(`@${name}`).slice(1).some((rest) => !/^[\p{L}\p{N}]/u.test(rest)),
  );
const unescaped = (markdown: string): string =>
  markdown.replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Notifies the people picked, if they are visible participants and their names are still in the text. */
export async function notifyMentions(
  ctx: WorkspaceContext,
  { taskId, commentId, text, userIds }: { taskId: string; commentId: string | null; text: string; userIds: string[] },
): Promise<void> {
  if (!userIds.length) return;
  const { rows: people } = await ctx.db.execute<{id: string; name: string}>(sql`
    select p.* from tasks t cross join lateral app.board_people(t.board_id) p
    where t.workspace_id=${ctx.workspace.id} and t.id=${taskId}
    and p.id=any(${sql.param(userIds)}::uuid[]) and p.id<>${ctx.userId}`);
  for (const { id } of people.filter(({ name }) => name && names(text, name))) {
    // Written out because plank_app may insert only these columns.
    await ctx.db.execute(sql`
      insert into notifications (workspace_id, recipient_id, actor_id, kind, task_id, comment_id)
      values (${ctx.workspace.id}, ${id}, ${ctx.userId}, 'mentioned', ${taskId}, ${commentId})`);
  }
}
