"use client";

import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, horizontalListSortingStrategy, SortableContext } from "@dnd-kit/sortable";
import { PlusIcon } from "lucide-react";
import { useId, useState } from "react";
import { createColumnAction } from "@/app/w/[slug]/b/actions";
import { Button } from "@/components/ui/button";
import { useDragScroll } from "@/hooks/use-drag-scroll";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import type { BoardColumn } from "@/services/boards";
import { type ShownCard, useBoard } from "./board-context";
import { Column } from "./column";
import { Composer } from "./composer";
import { detectCollisions, isColumn, keyboardCoordinates } from "./drag";
import { CardFace } from "./task-card";

export interface Drop {
  id: string;
  aboveId: string | null;
  belowId: string | null;
}
interface Props {
  columns: BoardColumn[];
  /** The visible tasks, in order. */
  cards: ShownCard[];
  totals: Map<string, number>;
  composingIn: string | null;
  onCompose: (columnId: string | null) => void;
  newTitle: string;
  onNewTitle: (title: string) => void;
  onCreateTask: (columnId: string, title: string) => void;
  onMoveTask: (columnId: string, drop: Drop) => void;
  onMoveColumn: (drop: Drop) => void;
}
/** Task IDs by column, as arranged so far by the drag in progress. */
type Layout = Map<string, string[]>;

/** The card glides from where it was let go to its place. */
const DROP = { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" };

const neighbours = (ids: string[], id: string): Drop => {
  const index = ids.indexOf(id);
  return { id, aboveId: ids[index - 1] ?? null, belowId: ids[index + 1] ?? null };
};

export function Kanban(props: Props) {
  const { columns, cards, totals, composingIn, onCompose, newTitle, onNewTitle, onCreateTask } = props;
  const { onMoveTask, onMoveColumn } = props;
  const { slug, boardId, isAdmin } = useBoard();
  const dndId = useId();
  const reducedMotion = useReducedMotion();
  const dragScroll = useDragScroll<HTMLDivElement>();
  const [layout, setLayout] = useState<Layout | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [addingColumn, setAddingColumn] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
      // Enter opens the task, so only Space picks it up.
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  const byId = new Map(cards.map((card) => [card.id, card]));
  const saved: Layout = new Map(columns.map(({ id }) => [id, cards.filter((c) => c.columnId === id).map((c) => c.id)]));
  const shown = layout ?? saved;
  const active = activeId ? byId.get(activeId) : undefined;
  const columnOf = (id: string): string | undefined =>
    shown.has(id) ? id : [...shown].find(([, ids]) => ids.includes(id))?.[0];

  function reset() {
    setLayout(null);
    setActiveId(null);
  }

  function onDragStart({ active }: DragStartEvent) {
    setActiveId(String(active.id));
    if (!isColumn(active)) setLayout(saved);
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || isColumn(active)) return;
    const id = String(active.id);
    const from = columnOf(id);
    const to = columnOf(String(over.id));
    if (!from || !to || from === to) return;
    const target = shown.get(to) ?? [];
    const overIndex = target.indexOf(String(over.id));
    const dragged = active.rect.current.translated;
    const below = dragged && dragged.top + dragged.height / 2 > over.rect.top + over.rect.height / 2;
    const index = overIndex < 0 ? target.length : overIndex + (below ? 1 : 0);
    const next = new Map(shown);
    next.set(from, (shown.get(from) ?? []).filter((other) => other !== id));
    next.set(to, [...target.slice(0, index), id, ...target.slice(index)]);
    setLayout(next);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const id = String(active.id);
    reset();
    if (!over) return;
    if (isColumn(active)) {
      const order = columns.map((column) => column.id);
      const to = order.indexOf(String(over.id));
      if (to >= 0 && over.id !== active.id) onMoveColumn(neighbours(arrayMove(order, order.indexOf(id), to), id));
      return;
    }
    const columnId = columnOf(id);
    if (!columnId) return;
    const ids = shown.get(columnId) ?? [];
    const from = ids.indexOf(id);
    const to = over.id === columnId ? ids.length - 1 : ids.indexOf(String(over.id));
    const order = arrayMove(ids, from, to < 0 ? from : to);
    const before = saved.get(columnId) ?? [];
    if (order.join() !== before.join()) {
      // The server does not know a task that is still being saved, so it cannot be a neighbour.
      onMoveTask(columnId, neighbours(order.filter((other) => !byId.get(other)?.pending), id));
    }
  }

  const nameOf = (id: string | number): string =>
    byId.get(String(id))?.title ?? columns.find((column) => column.id === id)?.name ?? "item";
  const place = (id: string | number): string => {
    const columnId = columnOf(String(id));
    const column = columns.find((c) => c.id === columnId)?.name ?? "";
    const ids = columnId ? (shown.get(columnId) ?? []) : [];
    const index = ids.indexOf(String(id));
    return index < 0 ? column : `${column}, position ${index + 1} of ${ids.length}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is over ${place(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) =>
      over ? `Dropped ${nameOf(active.id)} in ${place(over.id)}.` : `${nameOf(active.id)} went back.`,
    onDragCancel: ({ active }) => `Move cancelled. ${nameOf(active.id)} went back.`,
  };

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={detectCollisions}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Press Space to pick up, arrow keys to move, Space to drop, and Escape to cancel.",
        },
      }}
    >
      {/* relative: keeps screen-reader text, which is absolutely positioned, inside the scroll area. */}
      <div
        {...dragScroll}
        data-board-scroll
        className="data-pullable:cursor-grab data-pulling:cursor-grabbing data-pulling:select-none plank-scroll scroll-fade-x relative -mx-4 flex min-h-0 flex-1 items-start gap-3.5 overflow-x-auto px-4 pb-3 scroll-fade-4 md:-mx-6 md:px-6"
      >
        <SortableContext items={columns.map(({ id }) => id)} strategy={horizontalListSortingStrategy}>
          {columns.map((column, index) => (
            <Column
              key={column.id}
              column={column}
              index={index}
              columnCount={columns.length}
              cards={(shown.get(column.id) ?? []).flatMap((id) => byId.get(id) ?? [])}
              // Counts the task being dragged where it is now, not where it came from.
              total={
                (totals.get(column.id) ?? 0) + (shown.get(column.id)?.length ?? 0) - (saved.get(column.id)?.length ?? 0)
              }
              otherColumns={columns.filter(({ id }) => id !== column.id)}
              composing={composingIn === column.id}
              onCompose={(open) => onCompose(open ? column.id : null)}
              newTitle={newTitle}
              onNewTitle={onNewTitle}
              onCreateTask={onCreateTask}
            />
          ))}
        </SortableContext>
        {isAdmin && (
          <div className="w-[16rem] shrink-0">
            {addingColumn ? (
              <div className="rounded-2xl border bg-column p-2.5">
                <Composer
                  label="Column name"
                  submit="Add column"
                  action={(name) => createColumnAction(slug, { boardId, name })}
                  onClose={() => setAddingColumn(false)}
                />
              </div>
            ) : (
              <Button
                variant="ghost"
                className="h-11 w-full justify-start rounded-2xl border border-dashed border-border/90 px-3.5 text-muted-foreground hover:border-input hover:bg-column/70 hover:text-foreground"
                onClick={() => setAddingColumn(true)}
              >
                <PlusIcon /> Add column
              </Button>
            )}
          </div>
        )}
      </div>
      <DragOverlay dropAnimation={reducedMotion ? null : DROP}>
        {active && (
          <div className="motion-safe:rotate-[1.25deg] motion-safe:scale-[1.02]">
            <CardFace card={active} lifted />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
