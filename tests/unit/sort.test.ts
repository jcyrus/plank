import { describe, expect, it } from "vitest";
import { nextSort, readSort, type Sort, sortCards, writeSort } from "@/lib/sort";
import type { BoardColumn, Person, TaskCard } from "@/services/boards";

const card = (id: string, values: Partial<TaskCard> = {}): TaskCard => ({
  id, number: 1, title: id, columnId: "todo", priority: "none", assigneeIds: [], dueDate: null, labelIds: [], comments: 0, attachments: 0, hasDescription: false, ...values,
});
const columns = [{ id: "todo" }, { id: "done" }] as BoardColumn[];
const people = [{ id: "u1", name: "Zoe" }, { id: "u2", name: "adam" }] as Person[];
const order = (cards: TaskCard[], field: Sort["field"], descending = false) =>
  sortCards(cards, { field, descending }, columns, people).map(({ id }) => id).join(" ");

describe("sorting the list", () => {
  it("puts tasks without a value last either way", () => {
    const due = [card("a"), card("b", { dueDate: "2026-02-01" }), card("c", { dueDate: "2025-12-31" })];
    expect(order(due, "due")).toBe("c b a");
    expect(order(due, "due", true)).toBe("b c a");
    const priority = [card("a"), card("b", { priority: "low" }), card("c", { priority: "urgent" })];
    expect(order(priority, "priority", true)).toBe("c b a");
    expect(order(priority, "priority")).toBe("b c a");
    const assigned = [card("a"), card("b", { assigneeIds: ["u1"] }), card("c", { assigneeIds: ["u2"] }), card("d", { assigneeIds: ["gone"] })];
    expect(order(assigned, "assignee")).toBe("c b a d");
  });
  it("compares numbers in titles as numbers, ignoring case", () => {
    expect(order([card("Step 10"), card("step 9"), card("apple")], "title")).toBe("apple step 9 Step 10");
  });
  it("keeps the board's order between equals", () => {
    const cards = [card("a", { columnId: "done" }), card("b"), card("c")];
    expect(order(cards, "status")).toBe("b c a");
    expect(order(cards, "status", true)).toBe("a b c");
    expect(order(cards, "due")).toBe("b c a");
  });
  it("goes one way, the other, then off, with urgent first", () => {
    const due = nextSort(null, "due");
    expect(due).toEqual({ field: "due", descending: false });
    expect(nextSort(nextSort(due, "due"), "due")).toBeNull();
    expect(nextSort(due, "priority")).toEqual({ field: "priority", descending: true });
  });
  it("round-trips through the address and ignores unknown values", () => {
    const params = writeSort(new URLSearchParams("view=list"), { field: "due", descending: true });
    expect(params.toString()).toBe("view=list&sort=-due");
    expect(readSort(params)).toEqual({ field: "due", descending: true });
    expect(writeSort(params, null).toString()).toBe("view=list");
    expect(readSort(new URLSearchParams("sort=-nothing"))).toBeNull();
  });
});
