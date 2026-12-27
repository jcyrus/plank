import { describe, expect, it } from "vitest";
import { applyChange, applyEdits, type BulkChange, describeChange, reverseChange, reverseEdits, type TaskChange } from "@/lib/task-change";
import type { BoardColumn, Label, Person, TaskCard } from "@/services/boards";

const card = (id: string, columnId = "todo", values: Partial<TaskCard> = {}): TaskCard => ({
  id, number: 3, title: id, columnId, priority: "none", assigneeIds: ["ann"], dueDate: null, labelIds: ["bug"], comments: 0, attachments: 0, hasDescription: false, ...values,
});
const cards = [card("a"), card("b"), card("c"), card("x", "done"), card("y", "done")];
const ids = (list: TaskCard[], columnId: string) => list.filter((one) => one.columnId === columnId).map(({ id }) => id).join("");

describe("taking a change back", () => {
  it.each<[string, TaskChange]>([
    ["b", { title: "New" }],
    ["b", { priority: "high" }],
    ["b", { dueDate: "2030-01-01" }],
    ["b", { userId: "bob", assigned: true }],
    ["b", { userId: "ann", assigned: false }],
    ["b", { labelId: "bug", on: false }],
    ["b", { archived: true }],
    ["a", { archived: true }],
    ["c", { archived: true }],
    ["a", { columnId: "done", aboveId: "x", belowId: "y" }],
    ["b", { columnId: "done", aboveId: null, belowId: null }],
    ["c", { columnId: "todo", aboveId: null, belowId: "a" }],
  ])("restores the board after changing %s: %j", (id, change) => {
    const before = cards.find((one) => one.id === id)!;
    const after = applyChange(cards, before, change);
    expect(after).not.toEqual(cards);
    const undone = applyChange(after, before, reverseChange(before, change, cards));
    // Tasks are only ordered within their column.
    for (const column of ["todo", "done"]) expect(ids(undone, column)).toBe(ids(cards, column));
    expect(undone.find((one) => one.id === id)).toEqual(before);
  });
  it("leaves a task that has gone alone", () => {
    expect(applyChange(cards, card("gone"), { title: "x" })).toBe(cards);
  });
});

describe("taking a change to several tasks back", () => {
  const board = [
    card("a", "todo", { priority: "high" }), card("b"), card("c", "todo", { dueDate: "2030-01-01" }), card("d", "todo", { labelIds: [] }),
    card("x", "done", { assigneeIds: [] }), card("y", "done"),
  ];
  const end = { aboveId: null, belowId: null };
  it.each<[string, BulkChange]>([
    ["abcd", { columnId: "done", ...end }],
    ["acd", { columnId: "done", ...end }],
    ["bd", { columnId: "done", ...end }],
    ["abc", { archived: true }],
    ["bdx", { archived: true }],
    ["abcdxy", { archived: true }],
    ["abx", { priority: "low" }],
    ["abc", { dueDate: "2031-01-01" }],
    ["x", { userId: "ann", assigned: true }],
    ["abc", { labelId: "bug", on: false }],
  ])("restores the board after changing %s: %j", (chosen, change) => {
    const tasks = [...chosen].map((id) => board.find((one) => one.id === id)!);
    const after = applyEdits(board, tasks, [{ taskIds: [...chosen], change }]);
    expect(after).not.toEqual(board);
    const undone = applyEdits(after, tasks, reverseEdits(tasks, change, board));
    for (const column of ["todo", "done"]) expect(ids(undone, column)).toBe(ids(board, column));
    for (const one of board) expect(undone.find(({ id }) => id === one.id)).toEqual(one);
  });
  it("keeps the order given when tasks move", () => {
    const after = applyEdits(board, board, [{ taskIds: ["d", "a"], change: { columnId: "done", ...end } }]);
    expect(ids(after, "done")).toBe("xyda");
  });
});

it("says what was done", () => {
  const names = {
    boardKey: "WEB",
    columns: [{ id: "todo", name: "To do" }, { id: "done", name: "Done" }] as BoardColumn[],
    people: [{ id: "ann", name: "Ann" }] as Person[],
    labels: [{ id: "bug", name: "Bug" }] as Label[],
    priorities: { none: "No priority", low: "Low", medium: "Medium", high: "High", urgent: "Urgent" },
  };
  const say = (change: TaskChange) => describeChange(card("a"), change, names);
  expect(say({ columnId: "done", aboveId: null, belowId: null })).toBe("WEB-3 moved to Done");
  expect(say({ columnId: "todo", aboveId: null, belowId: null })).toBe("WEB-3 moved");
  expect(say({ priority: "high" })).toBe("WEB-3 set to high priority");
  expect(say({ priority: "none" })).toBe("WEB-3 set to no priority");
  expect(say({ userId: "ann", assigned: false })).toBe("Ann removed from WEB-3");
  expect(say({ labelId: "bug", on: true })).toBe("Bug added to WEB-3");
  expect(say({ archived: true })).toBe("WEB-3 archived");
  const sayAll = (change: TaskChange) => describeChange(cards, change, names);
  expect(sayAll({ columnId: "done", aboveId: null, belowId: null })).toBe("5 tasks moved to Done");
  expect(sayAll({ priority: "high" })).toBe("5 tasks set to high priority");
  expect(sayAll({ dueDate: null })).toBe("Due dates of 5 tasks cleared");
  expect(sayAll({ userId: "ann", assigned: true })).toBe("Ann assigned to 5 tasks");
});
