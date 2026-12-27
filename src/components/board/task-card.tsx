"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { MessageSquareIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { type ShownCard, useBoard } from "./board-context";
import { Assignees, DueDate, LabelChip, PriorityIcon } from "./task-bits";

export function CardFace({ card, lifted }: { card: ShownCard; lifted?: boolean }) {
  const { boardKey, people, labels, doneColumnId } = useBoard();
  const attached = labels.filter(({ id }) => card.labelIds.includes(id));
  return (
    <span
      className={cn(
        "grid w-full gap-2 rounded-[11px] bg-card px-3 py-2.5 text-left transition-[translate,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)]",
        lifted
          ? "cursor-grabbing shadow-(--card-shadow-lifted)"
          : "shadow-(--card-shadow) group-hover/card:shadow-(--card-shadow-hover) group-active/card:bg-secondary/40 motion-safe:group-hover/card:-translate-y-px motion-safe:group-active/card:translate-y-0",
      )}
    >
      <span className="text-[13.5px] leading-[1.38] font-medium tracking-[-0.006em] text-foreground wrap-anywhere">
        {card.title}
      </span>
      {attached.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {attached.map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
        </span>
      )}
      <span className="flex min-h-5.5 items-center gap-2 text-muted-foreground">
        <span className="font-mono text-[11px] font-medium text-muted-foreground/85 tabular-nums">
          {card.pending ? "Saving" : `${boardKey}-${card.number}`}
        </span>
        <PriorityIcon priority={card.priority} />
        <DueDate card={card} doneColumnId={doneColumnId} />
        {card.comments > 0 && (
          <span className="flex items-center gap-1 text-[11.5px] tabular-nums">
            <MessageSquareIcon aria-hidden className="size-3" />
            {card.comments}
            <span className="sr-only">{card.comments === 1 ? "comment" : "comments"}</span>
          </span>
        )}
        <span className="ml-auto">
          <Assignees ids={card.assigneeIds} people={people} />
        </span>
      </span>
    </span>
  );
}

export function SortableCard({ card, columnId }: { card: ShownCard; columnId: string }) {
  const { canEdit, openTask } = useBoard();
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: "task", columnId },
    disabled: !canEdit || card.pending,
  });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn(isDragging && "opacity-40")}>
      <button
        type="button"
        data-task={card.pending ? undefined : card.id}
        disabled={card.pending}
        {...(canEdit && !card.pending ? { ...attributes, ...listeners } : {})}
        onClick={(event) => openTask(card, event)}
        className="group/card block w-full touch-manipulation rounded-[11px] outline-none focus-visible:ring-3 focus-visible:ring-ring/55 disabled:opacity-60"
      >
        <CardFace card={card} />
      </button>
    </li>
  );
}
