import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardContext, type BoardContextValue, type ShownCard } from "@/components/board/board-context";
import { CardFace } from "@/components/board/task-card";

const labels = ["Bug", "Copy", "Design", "Later", "Legal"].map((name) => ({ id: name, name, color: "harbor" as const }));
const card: ShownCard = {
  id: "t", number: 4, title: "Task", columnId: "todo", priority: "none", assigneeIds: [], dueDate: null, labelIds: [],
  comments: 0, attachments: 0, hasDescription: false,
};
const text = (change: Partial<ShownCard>) =>
  renderToStaticMarkup(
    <BoardContext value={{ boardKey: "WEB", people: [], labels } as unknown as BoardContextValue}>
      <CardFace card={{ ...card, ...change }} />
    </BoardContext>,
  ).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

describe("a card", () => {
  it("shows only what the task has", () => {
    expect(text({})).toBe("|WEB-4|Task|");
    expect(text({ hasDescription: true, attachments: 2, comments: 1 })).toBe("|WEB-4|Task|Has a description|2|files|1|comment|");
  });
  it("folds labels after the third, and still names them", () => {
    expect(text({ labelIds: ["Bug", "Copy", "Design"] })).toBe("|WEB-4|Task|Bug|Copy|Design|");
    expect(text({ labelIds: labels.map(({ id }) => id) })).toBe("|WEB-4|Task|Bug|Copy|Design|+2|Later, Legal|");
  });
});
