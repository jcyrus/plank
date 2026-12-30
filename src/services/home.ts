import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { boards, columns, taskAssignees, tasks } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";

export function listMyTasks({ db, userId, workspace }: WorkspaceContext) {
  // A board's last column is finished work only when it has another column.
  const statuses = db.select({
    id: columns.id,
    name: columns.name,
    done: sql<boolean>`row_number() over (partition by ${columns.boardId} order by ${columns.position} desc) = 1
      and count(*) over (partition by ${columns.boardId}) > 1`.as("done"),
  }).from(columns).where(eq(columns.workspaceId, workspace.id)).as("statuses");

  return db.select({
    id: tasks.id, title: tasks.title, number: tasks.number, priority: tasks.priority,
    dueDate: tasks.dueDate, columnId: tasks.columnId, status: statuses.name,
    boardKey: boards.key, boardName: boards.name,
  }).from(taskAssignees)
    .innerJoin(tasks, and(eq(taskAssignees.taskId, tasks.id), eq(taskAssignees.workspaceId, tasks.workspaceId)))
    .innerJoin(boards, eq(tasks.boardId, boards.id))
    .innerJoin(statuses, eq(tasks.columnId, statuses.id))
    .where(and(eq(taskAssignees.workspaceId, workspace.id), eq(taskAssignees.userId, userId),
      isNull(tasks.archivedAt), eq(statuses.done, false)))
    .orderBy(asc(tasks.dueDate), desc(tasks.priority), asc(boards.position), asc(tasks.number));
}

export type HomeTask = Awaited<ReturnType<typeof listMyTasks>>[number];
