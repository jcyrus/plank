"use client";

import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { EllipsisIcon, GripVerticalIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { deleteColumnAction, renameColumnAction } from "@/app/w/[slug]/b/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMutation } from "@/hooks/use-mutation";
import { cn } from "@/lib/utils";
import type { BoardColumn } from "@/services/boards";
import { type ShownCard, useBoard } from "./board-context";
import { TaskComposer } from "./composer";
import { SortableCard } from "./task-card";

interface Props {
  column: BoardColumn;
  index: number;
  columnCount: number;
  cards: ShownCard[];
  /** Tasks in the column before filtering. */
  total: number;
  otherColumns: BoardColumn[];
  composing: boolean;
  onCompose: (open: boolean) => void;
  newTitle: string;
  onNewTitle: (title: string) => void;
  onCreateTask: (columnId: string, title: string) => void;
}

/** Subtle status dot colour keyed by column name/position — purely decorative alongside the column title. */
function columnDotColor(name: string, index: number, total: number): string {
  const lower = name.toLowerCase();
  if (/done|complete|shipped|resolved|closed/.test(lower)) return "bg-[#34c759] dark:bg-[#30d158]";
  if (/cancel|won't|wont|archived|dropped/.test(lower)) return "bg-[#8e8e93]";
  if (/progress|doing|active|dev|wip/.test(lower)) return "bg-[#007aff] dark:bg-[#0a84ff]";
  if (/review|qa|quality|test|verify/.test(lower)) return "bg-[#ff9500] dark:bg-[#ff9f0a]";
  if (/backlog|icebox/.test(lower)) return "bg-[#a1a1aa] dark:bg-[#636366]";
  if (total > 1 && index === total - 1) return "bg-[#34c759] dark:bg-[#30d158]";
  return "bg-[#8e8e93] dark:bg-[#8e8e93]";
}

export function Column({ column, index, columnCount, cards, total, otherColumns, composing, onCompose, newTitle, onNewTitle, onCreateTask }: Props) {
  const { canEdit, isAdmin } = useBoard();
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: column.id,
    data: { type: "column", name: column.name },
    disabled: { draggable: !isAdmin },
  });
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={column.name}
      // Full height, so a task can also be dropped in the space under a short column.
      className={cn("group/col h-full w-[17.5rem] shrink-0", isDragging && "opacity-50")}
    >
      <div className="flex max-h-full flex-col rounded-2xl border border-border/75 bg-column">
        <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-3.5">
          {renaming ? (
            <RenameColumn column={column} onClose={() => setRenaming(false)} />
          ) : (
            <>
              <span
                aria-hidden
                className={cn("size-2 shrink-0 rounded-full", columnDotColor(column.name, index, columnCount))}
              />
              <h2 className="truncate">{column.name}</h2>
              <span className="shrink-0 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] leading-none font-medium text-muted-foreground tabular-nums">
                {cards.length === total ? total : `${cards.length} of ${total}`}
              </span>
              {isAdmin && (
                <span className="ml-auto flex items-center gap-0.5 opacity-35 transition-opacity duration-150 group-focus-within/col:opacity-100 group-hover/col:opacity-100 [@media(hover:none)]:opacity-100">
                  <Button
                    ref={setActivatorNodeRef}
                    variant="ghost"
                    size="icon-xs"
                    className="cursor-grab touch-none text-muted-foreground hover:text-foreground"
                    {...attributes}
                    {...listeners}
                    aria-label={`Reorder ${column.name}`}
                  >
                    <GripVerticalIcon />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="text-muted-foreground hover:text-foreground"
                          aria-label={`${column.name} column options`}
                        />
                      }
                    >
                      <EllipsisIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem onClick={() => setRenaming(true)}>Rename</DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={otherColumns.length === 0}
                        onClick={() => setDeleting(true)}
                      >
                        Delete column
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              )}
            </>
          )}
        </div>
        <SortableContext items={cards.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
          <ul className="plank-scroll scroll-fade-y relative flex min-h-2 flex-col gap-2 overflow-y-auto px-2 py-1 scroll-fade-4">
            {cards.map((card) => (
              <SortableCard key={card.id} card={card} columnId={column.id} />
            ))}
          </ul>
        </SortableContext>
        {canEdit && (
          <div className="shrink-0 px-2 pt-1 pb-2">
            {composing ? (
              <TaskComposer
                value={newTitle}
                onValueChange={onNewTitle}
                onCreate={(title) => onCreateTask(column.id, title)}
                onClose={() => onCompose(false)}
              />
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start rounded-[10px] text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
                aria-label={`Add task to ${column.name}`}
                onClick={() => onCompose(true)}
              >
                <PlusIcon /> Add task
              </Button>
            )}
          </div>
        )}
      </div>
      <DeleteColumn column={column} destinations={otherColumns} open={deleting} onOpenChange={setDeleting} />
    </section>
  );
}

function RenameColumn({ column, onClose }: { column: BoardColumn; onClose: () => void }) {
  const { slug } = useBoard();
  const { mutate, pending, error } = useMutation();
  const [name, setName] = useState(column.name);
  return (
    <form
      className="flex flex-1 items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        mutate(() => renameColumnAction(slug, { columnId: column.id, name }), { onSuccess: onClose });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <Input
        autoFocus
        aria-label="Column name"
        aria-invalid={Boolean(error)}
        title={error}
        maxLength={50}
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="h-7 bg-background"
      />
      <Button type="submit" size="sm" disabled={pending}>
        Save
      </Button>
    </form>
  );
}

function DeleteColumn({
  column,
  destinations,
  open,
  onOpenChange,
}: {
  column: BoardColumn;
  destinations: BoardColumn[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { slug } = useBoard();
  const { mutate, pending, error } = useMutation();
  const [chosen, setChosen] = useState<string>();
  const destinationId = destinations.find(({ id }) => id === chosen)?.id ?? destinations[0]?.id ?? null;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {column.name}?</AlertDialogTitle>
          <AlertDialogDescription>Its tasks are kept, including archived ones.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={`destination-${column.id}`}>Move its tasks to</Label>
          <NativeSelect
            id={`destination-${column.id}`}
            value={destinationId ?? ""}
            onChange={(event) => setChosen(event.target.value)}
          >
            {destinations.map(({ id, name }) => (
              <NativeSelectOption key={id} value={id}>
                {name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => mutate(() => deleteColumnAction(slug, { columnId: column.id, destinationId }))}
          >
            Delete column
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
