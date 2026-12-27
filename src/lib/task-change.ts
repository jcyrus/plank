import type { BoardColumn, Label, Person, TaskCard } from "@/services/boards";
import { moveItem } from "./move-item";
import type { Priority } from "./roles";

type Place = { aboveId: string | null; belowId: string | null };

/** One change to a task, as made on the board, in the list or in its panel. */
export type TaskChange =
  | { title: string }
  | { priority: Priority }
  | { dueDate: string | null }
  | ({ columnId: string } & Place)
  | { userId: string; assigned: boolean }
  | { labelId: string; on: boolean }
  | { archived: true }
  | ({ archived: false } & Place);

/** A change that can be made to several tasks at once. */
export type BulkChange = Exclude<TaskChange, { title: string }>;

/** One change to some tasks. Those it moves end up together, in the order given here. */
export interface TaskEdit {
  taskIds: string[];
  change: BulkChange;
  /** The change this takes back. */
  undoing?: BulkChange;
}

/** What a change needs to know about the task it is made to. */
export type ChangedTask = Pick<
  TaskCard,
  "id" | "number" | "title" | "columnId" | "priority" | "dueDate" | "assigneeIds" | "labelIds"
>;

const toggled = (ids: string[], id: string, on: boolean): string[] =>
  on ? [...ids.filter((other) => other !== id), id] : ids.filter((other) => other !== id);

/** The task's fields after the change. */
export function changedFields(task: ChangedTask, change: TaskChange): Partial<ChangedTask> & { archived?: boolean } {
  if ("columnId" in change) return { columnId: change.columnId };
  if ("userId" in change) return { assigneeIds: toggled(task.assigneeIds, change.userId, change.assigned) };
  if ("labelId" in change) return { labelIds: toggled(task.labelIds, change.labelId, change.on) };
  if ("archived" in change) return { archived: change.archived };
  return change;
}

/** The board's tasks after the change. `card` is used if an archived task comes back. */
export function applyChange<T extends TaskCard>(cards: T[], card: T, change: TaskChange): T[] {
  const current = cards.find(({ id }) => id === card.id);
  if ("archived" in change) {
    if (change.archived) return cards.filter(({ id }) => id !== card.id);
    return current ? cards : moveItem(cards, card, change);
  }
  if (!current) return cards;
  const next = { ...current, ...changedFields(current, change) };
  return "columnId" in change ? moveItem(cards, next, change) : cards.map((one) => (one === current ? next : one));
}

/** Whether the change would make a difference to the task. */
export function needsChange(task: ChangedTask, change: BulkChange): boolean {
  if ("priority" in change) return task.priority !== change.priority;
  if ("dueDate" in change) return task.dueDate !== change.dueDate;
  if ("columnId" in change) return task.columnId !== change.columnId;
  if ("userId" in change) return task.assigneeIds.includes(change.userId) !== change.assigned;
  if ("labelId" in change) return task.labelIds.includes(change.labelId) !== change.on;
  return true;
}

/** The board's tasks after the edits. `known` are used if archived tasks come back. */
export function applyEdits<T extends TaskCard>(cards: T[], known: T[], edits: TaskEdit[]): T[] {
  return edits.reduce((current, { taskIds, change }) => {
    const ids = new Set(taskIds);
    if ("archived" in change && change.archived) return current.filter(({ id }) => !ids.has(id));
    if (!("aboveId" in change)) return current.map((card) => (ids.has(card.id) ? { ...card, ...changedFields(card, change) } : card));
    let { aboveId } = change;
    for (const id of taskIds) {
      const card = known.find((one) => one.id === id);
      if (!card) continue;
      current = applyChange(current, card, { ...change, aboveId });
      aboveId = id;
    }
    return current;
  }, cards);
}

/** The edits that take a change to several tasks back. `cards` are the board's tasks before it, in order. */
export function reverseEdits(tasks: ChangedTask[], change: BulkChange, cards: Pick<TaskCard, "id" | "columnId">[]): TaskEdit[] {
  if (!("columnId" in change || "archived" in change)) {
    const edits = new Map<string, TaskEdit>();
    for (const task of tasks) {
      const back = reverseChange(task, change, cards) as BulkChange;
      const key = JSON.stringify(back);
      const edit = edits.get(key);
      if (edit) edit.taskIds.push(task.id);
      else edits.set(key, { taskIds: [task.id], change: back, undoing: change });
    }
    return [...edits.values()];
  }
  // Neighbours that left together return together, beside the nearest task that stayed.
  const chosen = new Set(tasks.map(({ id }) => id));
  const edits: TaskEdit[] = [];
  for (const columnId of new Set(tasks.map((task) => task.columnId))) {
    const column = cards.filter((card) => card.columnId === columnId).map(({ id }) => id);
    for (let start = 0; start < column.length; start += 1) {
      if (!chosen.has(column[start]!)) continue;
      let end = start + 1;
      while (end < column.length && chosen.has(column[end]!)) end += 1;
      const place = { aboveId: column[start - 1] ?? null, belowId: column[end] ?? null };
      const back: BulkChange = "columnId" in change ? { columnId, ...place } : { archived: false, ...place };
      edits.push({ taskIds: column.slice(start, end), change: back, undoing: change });
      start = end;
    }
  }
  return edits;
}

/** The change that takes this one back. `cards` are the board's tasks before it, in order. */
export function reverseChange(task: ChangedTask, change: TaskChange, cards: Pick<TaskCard, "id" | "columnId">[]): TaskChange {
  if ("title" in change) return { title: task.title };
  if ("priority" in change) return { priority: task.priority };
  if ("dueDate" in change) return { dueDate: task.dueDate };
  if ("userId" in change) return { ...change, assigned: !change.assigned };
  if ("labelId" in change) return { ...change, on: !change.on };
  if ("archived" in change && !change.archived) return { archived: true };
  const column = cards.filter(({ columnId }) => columnId === task.columnId).map(({ id }) => id);
  const index = column.indexOf(task.id);
  const place = { aboveId: column[index - 1] ?? null, belowId: index < 0 ? null : (column[index + 1] ?? null) };
  return "archived" in change ? { archived: false, ...place } : { columnId: task.columnId, ...place };
}

export interface Names {
  boardKey: string;
  columns: BoardColumn[];
  people: Person[];
  labels: Label[];
  priorities: Record<Priority, string>;
}

/** Says what was done, such as "WEB-3 moved to Done" or "5 tasks moved to Done". */
export function describeChange(changed: ChangedTask | ChangedTask[], change: TaskChange, names: Names): string {
  const all = [changed].flat();
  const task = all[0]!;
  const many = all.length > 1;
  const key = many ? `${all.length} tasks` : `${names.boardKey}-${task.number}`;
  const name = (list: { id: string; name: string }[], id: string) => list.find((one) => one.id === id)?.name ?? "";
  if ("title" in change) return `${key} renamed`;
  if ("priority" in change) return `${key} set to ${names.priorities[change.priority].toLowerCase()}${change.priority === "none" ? "" : " priority"}`;
  if ("dueDate" in change && many) return `Due dates of ${key} ${change.dueDate ? "changed" : "cleared"}`;
  if ("dueDate" in change) return `${key} due date ${change.dueDate ? "changed" : "cleared"}`;
  if ("columnId" in change) return change.columnId === task.columnId ? `${key} moved` : `${key} moved to ${name(names.columns, change.columnId)}`;
  if ("userId" in change) return `${name(names.people, change.userId)} ${change.assigned ? "assigned to" : "removed from"} ${key}`;
  if ("labelId" in change) return `${name(names.labels, change.labelId)} ${change.on ? "added to" : "removed from"} ${key}`;
  return `${key} ${change.archived ? "archived" : "restored"}`;
}
