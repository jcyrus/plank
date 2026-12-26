"use client";

import { createTaskAction } from "@/app/w/[slug]/b/actions";
import type { BoardColumn, TaskCard } from "@/services/boards";
import { useBoard } from "./board-context";
import { Composer } from "./composer";
import { Assignees, DueDate, LabelChip, PriorityIcon } from "./task-bits";

interface Props {
  columns: BoardColumn[];
  cards: TaskCard[];
  composingIn: string | null;
  onCompose: (columnId: string | null) => void;
}

export function ListView({ columns, cards, composingIn, onCompose }: Props) {
  const { slug, boardKey, people, labels, doneColumnId, openTask } = useBoard();
  return (
    <div className="grid gap-6">
      {columns.map((column) => {
        const rows = cards.filter(({ columnId }) => columnId === column.id);
        return (
          <section key={column.id} aria-label={column.name}>
            <h2 className="border-b pb-1.5">
              {column.name} <span className="ml-1 text-xs font-normal text-muted-foreground">{rows.length}</span>
            </h2>
            <ul className="divide-y">
              {rows.map((card) => {
                return (
                  <li key={card.id}>
                    <button
                      type="button"
                      data-task={card.id}
                      onClick={(event) => openTask(card.number, event)}
                      className="flex w-full items-center gap-3 px-1 py-1.5 text-left -outline-offset-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">
                        {boardKey}-{card.number}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{card.title}</span>
                      <span className="flex gap-2.5 max-md:hidden">
                        {labels
                          .filter(({ id }) => card.labelIds.includes(id))
                          .map((label) => (
                            <LabelChip key={label.id} label={label} />
                          ))}
                      </span>
                      <DueDate card={card} doneColumnId={doneColumnId} />
                      <span className="flex w-4 text-muted-foreground">
                        <PriorityIcon priority={card.priority} />
                      </span>
                      <span className="flex w-16 shrink-0 justify-end">
                        <Assignees ids={card.assigneeIds} people={people} />
                      </span>
                    </button>
                  </li>
                );
              })}
              {rows.length === 0 && <li className="px-1 py-1.5 text-muted-foreground">No tasks</li>}
            </ul>
            {composingIn === column.id && (
              <div className="max-w-md pt-2">
                <Composer
                  label="Task title"
                  submit="Add task"
                  action={(title) => createTaskAction(slug, { columnId: column.id, title })}
                  onClose={() => onCompose(null)}
                />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
