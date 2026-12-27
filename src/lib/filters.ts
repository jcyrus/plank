import type { Label, Person, TaskCard } from "@/services/boards";
import { PRIORITIES, type Priority } from "./roles";

export const DUE_FILTERS = ["overdue", "week", "none"] as const;
export type DueFilter = (typeof DUE_FILTERS)[number];
export const UNASSIGNED = "none";

export interface Filters {
  assignees: string[];
  labels: string[];
  priorities: Priority[];
  due: DueFilter | null;
}
/** Known by its name, whatever the case of its letters. */
export interface SavedFilter {
  name: string;
  filters: Filters;
}
export const NO_FILTERS: Filters = { assignees: [], labels: [], priorities: [], due: null };

const list = (params: URLSearchParams, name: string): string[] => params.get(name)?.split(",").filter(Boolean) ?? [];

export function readFilters(params: URLSearchParams): Filters {
  return {
    assignees: list(params, "assignee"),
    labels: list(params, "label"),
    priorities: PRIORITIES.filter((priority) => list(params, "priority").includes(priority)),
    due: DUE_FILTERS.find((due) => due === params.get("due")) ?? null,
  };
}

export const isFiltering = ({ assignees, labels, priorities, due }: Filters): boolean =>
  Boolean(assignees.length || labels.length || priorities.length || due);

export function writeFilters(params: URLSearchParams, filters: Filters): URLSearchParams {
  const next = new URLSearchParams(params);
  const values = {
    assignee: filters.assignees.join(","),
    label: filters.labels.join(","),
    priority: filters.priorities.join(","),
    due: filters.due ?? "",
  };
  for (const [name, value] of Object.entries(values)) {
    if (value) next.set(name, value);
    else next.delete(name);
  }
  return next;
}

export function sameFilters(a: Filters, b: Filters): boolean {
  const same = (one: string[], other: string[]) => one.length === other.length && one.every((value) => other.includes(value));
  return a.due === b.due && same(a.assignees, b.assignees) && same(a.labels, b.labels) && same(a.priorities, b.priorities);
}

/**
 * The filters without people and labels that are gone. Null if that leaves nothing of what one of them
 * asked for, because dropping it would show more tasks than were meant.
 */
export function knownFilters(filters: Filters, people: Pick<Person, "id">[], labels: Pick<Label, "id">[]): Filters | null {
  const assignees = filters.assignees.filter((id) => id === UNASSIGNED || people.some((person) => person.id === id));
  const known = filters.labels.filter((id) => labels.some((label) => label.id === id));
  if (filters.assignees.length && !assignees.length) return null;
  if (filters.labels.length && !known.length) return null;
  return { ...filters, assignees, labels: known };
}

const names = new Intl.Collator("en", { numeric: true });
export const inNameOrder = (saved: SavedFilter[]): SavedFilter[] => saved.toSorted((a, b) => names.compare(a.name, b.name));
export const findSaved = (saved: SavedFilter[], name: string): SavedFilter | undefined =>
  saved.find((one) => one.name.toLowerCase() === name.trim().toLowerCase());

/** The list once a filter is saved under this name, or deleted if there is none. */
export function changeSaved(saved: SavedFilter[], { name, filters }: { name: string; filters: Filters | null }): SavedFilter[] {
  const old = findSaved(saved, name);
  const rest = saved.filter((one) => one !== old);
  return filters ? inNameOrder([...rest, { name, filters }]) : rest;
}

/** A calendar date in the viewer's own time zone, as YYYY-MM-DD. */
export function localDate(date: Date, plusDays = 0): string {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + plusDays);
  return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0")].join("-");
}

/** `doneColumnId` is the board's last column, where a passed due date no longer matters. */
export function isOverdue(card: Pick<TaskCard, "dueDate" | "columnId">, doneColumnId: string | undefined, now: Date): boolean {
  return card.dueDate !== null && card.columnId !== doneColumnId && card.dueDate < localDate(now);
}

export function matches(card: TaskCard, filters: Filters, doneColumnId: string | undefined, now: Date): boolean {
  const { assignees, labels, priorities, due } = filters;
  const assigned = card.assigneeIds.length ? card.assigneeIds : [UNASSIGNED];
  if (assignees.length && !assigned.some((id) => assignees.includes(id))) return false;
  if (labels.length && !labels.some((id) => card.labelIds.includes(id))) return false;
  if (priorities.length && !priorities.includes(card.priority)) return false;
  if (due === "none") return card.dueDate === null;
  if (due === "overdue") return isOverdue(card, doneColumnId, now);
  if (due === "week") return card.dueDate !== null && card.dueDate >= localDate(now) && card.dueDate <= localDate(now, 7);
  return true;
}
