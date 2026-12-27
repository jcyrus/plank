import type { BoardColumn, Person, TaskCard } from "@/services/boards";
import { PRIORITIES } from "./roles";

export const SORT_FIELDS = ["title", "status", "due", "priority", "assignee"] as const;
export type SortField = (typeof SORT_FIELDS)[number];
export interface Sort {
  field: SortField;
  descending: boolean;
}

/** Urgent first is what people look for. Everything else begins at A, or at the earliest date. */
const startsDescending = (field: SortField): boolean => field === "priority";

/** Read from the address, as "due" or "-due". */
export function readSort(params: URLSearchParams): Sort | null {
  const value = params.get("sort") ?? "";
  const descending = value.startsWith("-");
  const field = SORT_FIELDS.find((name) => name === value.slice(descending ? 1 : 0));
  return field ? { field, descending } : null;
}

export function writeSort(params: URLSearchParams, sort: Sort | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (sort) next.set("sort", `${sort.descending ? "-" : ""}${sort.field}`);
  else next.delete("sort");
  return next;
}

/** One way, then the other, then back to the board's own order. */
export function nextSort(current: Sort | null, field: SortField): Sort | null {
  const first = startsDescending(field);
  if (current?.field !== field) return { field, descending: first };
  return current.descending === first ? { field, descending: !first } : null;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Sorts tasks. Those without a value come last either way, and equal ones keep the board's order. */
export function sortCards<T extends TaskCard>(cards: T[], { field, descending }: Sort, columns: BoardColumn[], people: Person[]): T[] {
  const place = new Map(columns.map(({ id }, index) => [id, index]));
  const value = (card: T): string | number | null => {
    switch (field) {
      case "title":
        return card.title;
      case "status":
        return place.get(card.columnId) ?? null;
      case "due":
        return card.dueDate;
      case "priority":
        return PRIORITIES.indexOf(card.priority) || null;
      case "assignee":
        // The first one shown.
        return people.find(({ id }) => card.assigneeIds.includes(id))?.name ?? null;
    }
  };
  return cards
    .map((card) => ({ card, value: value(card), place: place.get(card.columnId) ?? 0 }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        return Number(a.value === null) - Number(b.value === null) || a.place - b.place;
      }
      const order =
        typeof a.value === "number" && typeof b.value === "number"
          ? a.value - b.value
          : byName.compare(String(a.value), String(b.value));
      return (descending ? -order : order) || a.place - b.place;
    })
    .map(({ card }) => card);
}
