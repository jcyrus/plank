import {
  archiveTaskAction,
  assignAction,
  editTaskAction,
  moveTaskAction,
  restoreTaskAction,
  setLabelAction,
} from "@/app/w/[slug]/b/actions";
import type { ActionState } from "@/lib/action";
import type { TaskChange } from "@/lib/task-change";

/**
 * Saves a change. When it takes back an earlier one, pass that as `undoing`: the server then refuses if
 * someone has changed the same thing since.
 */
export function sendChange(slug: string, taskId: string, change: TaskChange, undoing?: TaskChange): Promise<ActionState> {
  if ("columnId" in change) {
    const fromColumnId = undoing && "columnId" in undoing ? undoing.columnId : undefined;
    return moveTaskAction(slug, { taskId, ...change, fromColumnId });
  }
  if ("userId" in change) return assignAction(slug, { taskId, ...change });
  if ("labelId" in change) return setLabelAction(slug, { taskId, ...change });
  if ("archived" in change) {
    if (change.archived) return archiveTaskAction(slug, { taskId });
    return restoreTaskAction(slug, { taskId, aboveId: change.aboveId, belowId: change.belowId });
  }
  const expected = undoing && ("title" in undoing || "priority" in undoing || "dueDate" in undoing) ? undoing : undefined;
  return editTaskAction(slug, { taskId, ...change, expected });
}
