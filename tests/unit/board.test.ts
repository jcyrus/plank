import { describe, expect, it } from "vitest";
import { changeSaved, type Filters, isOverdue, knownFilters, localDate, matches, readFilters, sameFilters, writeFilters } from "@/lib/filters";
import { moveItem } from "@/lib/move-item";
import type { TaskCard } from "@/services/boards";

const now = new Date(2026, 0, 30, 23, 30);
const card = (change: Partial<TaskCard> = {}): TaskCard => ({
  id: "t1",
  columnId: "todo",
  number: 1,
  title: "Task",
  priority: "none",
  assigneeIds: [],
  dueDate: null,
  labelIds: [],
  comments: 0,
  attachments: 0,
  hasDescription: false,
  ...change,
});
const none: Filters = { assignees: [], labels: [], priorities: [], due: null };

describe("moveItem", () => {
  const items = ["a", "b", "c"].map((id) => ({ id }));
  const move = (id: string, aboveId: string | null, belowId: string | null) =>
    moveItem(items, { id }, { aboveId, belowId })
      .map((item) => item.id)
      .join("");
  it("places the item by its neighbours, as the server does", () => {
    expect(move("a", "b", "c")).toBe("bac");
    expect(move("c", null, "a")).toBe("cab");
    expect(move("a", null, null)).toBe("bca");
    expect(move("a", "missing", "c")).toBe("bac");
  });
});

describe("dates", () => {
  it("counts days in the viewer's time zone and across months", () => {
    expect(localDate(now)).toBe("2026-01-30");
    expect(localDate(now, 7)).toBe("2026-02-06");
  });
  it("is overdue only after the due day, and never in the last column", () => {
    expect(isOverdue(card({ dueDate: "2026-01-29" }), "done", now)).toBe(true);
    expect(isOverdue(card({ dueDate: "2026-01-30" }), "done", now)).toBe(false);
    expect(isOverdue(card({ dueDate: "2026-01-29", columnId: "done" }), "done", now)).toBe(false);
    expect(isOverdue(card(), "done", now)).toBe(false);
  });
});

describe("filters", () => {
  it("survive a trip through the address and leave other parameters alone", () => {
    const filters: Filters = { assignees: ["u1", "none"], labels: ["l1"], priorities: ["high"], due: "week" };
    const params = writeFilters(new URLSearchParams("view=list"), filters);
    expect(params.get("view")).toBe("list");
    expect(readFilters(params)).toEqual(filters);
    expect(writeFilters(params, none).toString()).toBe("view=list");
  });
  it("ignore values they do not know", () => {
    expect(readFilters(new URLSearchParams("priority=huge&due=someday"))).toEqual(none);
  });
  it("are the same whatever the order, and drop what is gone unless nothing would be left", () => {
    const filters: Filters = { ...none, assignees: ["ann", "none"], labels: ["bug", "copy"] };
    expect(sameFilters(filters, { ...filters, labels: ["copy", "bug"] })).toBe(true);
    expect(sameFilters(filters, { ...filters, labels: ["copy"] })).toBe(false);
    expect(sameFilters(filters, { ...filters, due: "week" })).toBe(false);
    expect(knownFilters(filters, [], [{ id: "bug" }])).toEqual({ ...none, assignees: ["none"], labels: ["bug"] });
    expect(knownFilters(filters, [{ id: "ann" }], [])).toBeNull();
    expect(knownFilters({ ...none, assignees: ["ann"], due: "week" }, [], [])).toBeNull();
  });
  it("are saved in name order, replaced by name and deleted", () => {
    const save = (name: string, filters: Filters | null = none) => ({ name, filters });
    const saved = ["Week 10", "week 2", "Bugs"].reduce((list, name) => changeSaved(list, save(name)), [] as { name: string; filters: Filters }[]);
    expect(saved.map(({ name }) => name)).toEqual(["Bugs", "week 2", "Week 10"]);
    const replaced = changeSaved(saved, save("WEEK 2", { ...none, due: "week" }));
    expect(replaced.map(({ name, filters }) => [name, filters.due])).toEqual([["Bugs", null], ["WEEK 2", "week"], ["Week 10", null]]);
    expect(changeSaved(replaced, save("bugs", null)).map(({ name }) => name)).toEqual(["WEEK 2", "Week 10"]);
  });
  it("match any value within a filter and every filter together", () => {
    const task = card({ assigneeIds: ["u3", "u1"], labelIds: ["l1"], priority: "high", dueDate: "2026-02-06" });
    const check = (change: Partial<Filters>, on = task) => matches(on, { ...none, ...change }, "done", now);
    expect(check({ assignees: ["u2", "u1"], labels: ["l1", "l2"], priorities: ["high"], due: "week" })).toBe(true);
    expect(check({ assignees: ["u1"], labels: ["l2"] })).toBe(false);
    expect(check({ assignees: ["none"] })).toBe(false);
    expect(check({ assignees: ["none"] }, card())).toBe(true);
    expect(check({ due: "none" }, card())).toBe(true);
    expect(check({ due: "week" }, card({ dueDate: "2026-02-07" }))).toBe(false);
    expect(check({ due: "overdue" })).toBe(false);
  });
});
