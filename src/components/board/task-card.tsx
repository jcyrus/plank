"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlignLeftIcon, LinkIcon, type LucideIcon, Maximize2Icon, MessageSquareIcon, PaperclipIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type ShownCard, useBoard } from "./board-context";
import { Assignees, DueDate, LabelChip, PriorityIcon } from "./task-bits";

const SHOWN_LABELS = 3;

function Count({ icon: Icon, count, one, many }: { icon: LucideIcon; count: number; one: string; many: string }) {
  if (!count) return null;
  return (
    <span className="flex items-center gap-1 text-[11.5px] tabular-nums">
      <Icon aria-hidden className="size-3" />
      {count}
      <span className="sr-only">{count === 1 ? one : many}</span>
    </span>
  );
}

export function CardFace({ card, lifted }: { card: ShownCard; lifted?: boolean }) {
  const { boardKey, people, labels, doneColumnId } = useBoard();
  const attached = labels.filter(({ id }) => card.labelIds.includes(id));
  const extra = attached.slice(SHOWN_LABELS);
  const hasFooter =
    card.dueDate || card.hasDescription || card.attachments > 0 || card.comments > 0 || card.assigneeIds.length > 0;
  return (
    <span
      className={cn(
        "grid w-full gap-1.5 rounded-[11px] bg-card px-3 py-2.5 text-left transition-[translate,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)]",
        lifted
          ? "cursor-grabbing shadow-(--card-shadow-lifted)"
          : "shadow-(--card-shadow) group-hover/item:shadow-(--card-shadow-hover) group-active/card:bg-secondary/40 motion-safe:group-hover/item:-translate-y-px motion-safe:group-active/card:translate-y-0",
      )}
    >
      <span className="flex min-h-5 items-center gap-2">
        <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
          {card.pending ? "Saving" : `${boardKey}-${card.number}`}
        </span>
        <PriorityIcon priority={card.priority} />
      </span>
      <span
        title={card.title}
        className="line-clamp-3 text-[13.5px] leading-[1.38] font-medium tracking-[-0.006em] text-foreground wrap-anywhere"
      >
        {card.title}
      </span>
      {attached.length > 0 && (
        <span className="flex flex-wrap gap-1.5 pt-0.5">
          {attached.slice(0, SHOWN_LABELS).map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
          {extra.length > 0 && (
            <span
              title={extra.map(({ name }) => name).join(", ")}
              className="rounded-full bg-secondary px-2 py-0.5 text-[11px] leading-4 font-medium text-secondary-foreground"
            >
              <span aria-hidden>+{extra.length}</span>
              <span className="sr-only">{extra.map(({ name }) => name).join(", ")}</span>
            </span>
          )}
        </span>
      )}
      {hasFooter && (
        <span className="flex min-h-5.5 items-center gap-2.5 pt-0.5 text-muted-foreground">
          <DueDate card={card} doneColumnId={doneColumnId} />
          {card.hasDescription && (
            <span title="Has a description">
              <AlignLeftIcon aria-hidden className="size-3" />
              <span className="sr-only">Has a description</span>
            </span>
          )}
          <Count icon={PaperclipIcon} count={card.attachments} one="file" many="files" />
          <Count icon={MessageSquareIcon} count={card.comments} one="comment" many="comments" />
          <span className="ml-auto">
            <Assignees stacked ids={card.assigneeIds} people={people} />
          </span>
        </span>
      )}
    </span>
  );
}

/** Beside the card's button, not in it: buttons cannot nest, and a press here must not start a drag. */
function QuickActions({ card }: { card: ShownCard }) {
  const { boardKey, openTask, copyLink } = useBoard();
  const key = `${boardKey}-${card.number}`;
  return (
    <span className="absolute top-1.5 right-1.5 flex gap-0.5 rounded-[8px] bg-card opacity-0 transition-opacity duration-150 group-hover/item:opacity-100 group-has-focus-visible/item:opacity-100 [@media(hover:none)]:hidden">
      {/* L and F do these from the keyboard. */}
      <Button
        variant="ghost"
        size="icon-xs"
        tabIndex={-1}
        aria-label={`Copy link to ${key}`}
        title="Copy link (L)"
        className="text-muted-foreground hover:text-foreground"
        onClick={() => copyLink(card)}
      >
        <LinkIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        tabIndex={-1}
        aria-label={`Open ${key} in full view`}
        title="Open full view (F)"
        className="text-muted-foreground hover:text-foreground"
        onClick={(event) => openTask(card, event, true)}
      >
        <Maximize2Icon />
      </Button>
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
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn("group/item relative", isDragging && "opacity-40")}>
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
      {!card.pending && !isDragging && <QuickActions card={card} />}
    </li>
  );
}
