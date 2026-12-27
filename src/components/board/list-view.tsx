"use client";

import type { BoardColumn } from "@/services/boards";
import { type ShownCard, useBoard } from "./board-context";
import { TaskComposer } from "./composer";
import { Assignees, DueDate, LabelChip, PriorityIcon } from "./task-bits";

interface Props {
  columns: BoardColumn[];
  cards: ShownCard[];
  composingIn: string | null;
  onCompose: (columnId: string | null) => void;
  newTitle: string;
  onNewTitle: (title: string) => void;
  onCreateTask: (columnId: string, title: string) => void;
}

export function ListView({ columns, cards, composingIn, onCompose, newTitle, onNewTitle, onCreateTask }: Props) {
  const { boardKey, people, labels, doneColumnId, openTask } = useBoard();
  return (
    <div className="grid grid-cols-1 gap-6">
      {columns.map((column) => {
        const rows = cards.filter(({ columnId }) => columnId === column.id);
        return (
          <section key={column.id} aria-label={column.name}>
            <h2 className="border-b px-2 pb-1.5">
              {column.name} <span className="ml-1 text-xs font-normal text-muted-foreground">{rows.length}</span>
            </h2>
            <ul className="divide-y">
              {rows.map((card) => {
                return (
                  <li key={card.id}>
                    <button
                      type="button"
                      data-task={card.pending ? undefined : card.id}
                      disabled={card.pending}
                      onClick={(event) => openTask(card, event)}
                      className="flex w-full items-center gap-3 px-2 py-1.5 text-left -outline-offset-2 transition-colors duration-150 hover:bg-accent active:bg-accent/70 disabled:opacity-60 max-md:py-3 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">
                        {card.pending ? "Saving" : `${boardKey}-${card.number}`}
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
                      <span className="flex w-16 shrink-0 justify-end max-md:w-auto">
                        <Assignees ids={card.assigneeIds} people={people} />
                      </span>
                    </button>
                  </li>
                );
              })}
              {rows.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">No tasks</li>}
            </ul>
            {composingIn === column.id && (
              <div className="max-w-md pt-2">
                <TaskComposer
                  value={newTitle}
                  onValueChange={onNewTitle}
                  onCreate={(title) => onCreateTask(column.id, title)}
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
