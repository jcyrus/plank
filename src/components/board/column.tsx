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

export function Column({ column, cards, total, otherColumns, composing, onCompose, newTitle, onNewTitle, onCreateTask }: Props) {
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
      className={cn("h-full w-72 shrink-0", isDragging && "opacity-50")}
    >
      <div className="flex max-h-full flex-col rounded-lg bg-column">
      <div className="flex h-10 shrink-0 items-center gap-1 pr-1.5 pl-3">
        {renaming ? (
          <RenameColumn column={column} onClose={() => setRenaming(false)} />
        ) : (
          <>
            <h2 className="truncate">{column.name}</h2>
            <span className="px-1 text-xs text-muted-foreground tabular-nums">
              {cards.length === total ? total : `${cards.length} of ${total}`}
            </span>
            {isAdmin && (
              <span className="ml-auto flex">
                <Button
                  ref={setActivatorNodeRef}
                  variant="ghost"
                  size="icon-xs"
                  className="cursor-grab touch-none text-muted-foreground"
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
                        className="text-muted-foreground"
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
        <ul className="relative flex min-h-2 flex-col gap-1.5 overflow-y-auto px-1.5 pt-0.5 pb-1.5">
          {cards.map((card) => (
            <SortableCard key={card.id} card={card} columnId={column.id} />
          ))}
        </ul>
      </SortableContext>
      {canEdit && (
        <div className="shrink-0 px-1.5 pb-1.5">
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
              className="w-full justify-start text-muted-foreground"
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
