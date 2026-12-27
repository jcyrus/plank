"use client";

import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon } from "lucide-react";
import { type KeyboardEvent, memo, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { PRIORITIES, type Priority } from "@/lib/roles";
import { nextSort, type Sort, sortCards, type SortField } from "@/lib/sort";
import { cn } from "@/lib/utils";
import type { BoardColumn, Label, Person } from "@/services/boards";
import { type ShownCard, useBoard } from "./board-context";
import { TaskComposer } from "./composer";
import { Assignees, DueDate, LabelChip, PRIORITY_NAMES, PriorityIcon } from "./task-bits";

export type CardChange =
  | { title: string }
  | { columnId: string }
  | { priority: Priority }
  | { dueDate: string | null }
  | { userId: string; assigned: boolean }
  | { labelIds: string[] };

interface Props {
  columns: BoardColumn[];
  cards: ShownCard[];
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  onEdit: (card: ShownCard, change: CardChange) => void;
  composingIn: string | null;
  onCompose: (columnId: string | null) => void;
  newTitle: string;
  onNewTitle: (title: string) => void;
  onCreateTask: (columnId: string, title: string) => void;
}

type Field = "title" | "status" | "labels" | "due" | "priority" | "assignees";

/** Columns appear as the window gets room for them. A phone keeps what a card shows. */
const FIELDS: { field: Field; name: string; sort?: SortField; className: string }[] = [
  { field: "title", name: "Task", sort: "title", className: "" },
  { field: "status", name: "Status", sort: "status", className: "w-32 max-lg:hidden" },
  { field: "labels", name: "Labels", className: "w-36 max-xl:hidden" },
  { field: "due", name: "Due", sort: "due", className: "w-24 max-md:w-19" },
  { field: "priority", name: "Priority", sort: "priority", className: "w-24 max-lg:w-20 max-md:w-14" },
  { field: "assignees", name: "Assignees", sort: "assignee", className: "w-24 max-lg:w-26 max-md:w-17" },
];
const widths = Object.fromEntries(FIELDS.map(({ field, className }) => [field, className])) as Record<Field, string>;

interface Editing {
  id: string;
  field: Field;
  /** The cell's button, which the menu opens from. */
  cell: HTMLElement;
  /** The rows as they stood. They stay put until the edit is done, even if it changes their order. */
  order: string[];
}

/** Tasks as a table: in the board's columns, or sorted as one list. Cells are edited in place. */
export function ListView(props: Props) {
  const { columns, cards, sort, onSort, onEdit, composingIn, onCompose, newTitle, onNewTitle, onCreateTask } = props;
  const { boardKey, canEdit, people, labels, doneColumnId, cards: allCards, openTask } = useBoard();
  const [started, setEditing] = useState<Editing | null>(null);
  const table = useRef<HTMLTableElement>(null);
  // Kept while the menu fades out, so that its content does not vanish first.
  const [menu, setMenu] = useState<Editing | null>(null);

  const byId = new Map(allCards.map((card) => [card.id, card]));
  // Someone else may delete the task meanwhile, which ends the edit.
  const editing = started && byId.has(started.id) ? started : null;
  let rows = editing ? editing.order.flatMap((id) => byId.get(id) ?? []) : cards;
  if (sort && !editing) rows = [...sortCards(rows.filter((c) => !c.pending), sort, columns, people), ...rows.filter((c) => c.pending)];
  const groups = sort
    ? [{ column: null, rows }]
    : columns.map((column) => ({ column, rows: rows.filter(({ columnId }) => columnId === column.id) }));

  function edit(id: string, field: Field, cell: HTMLElement) {
    const next = { id, field, cell, order: groups.flatMap((group) => group.rows.map((card) => card.id)) };
    setEditing(next);
    if (field !== "title" && field !== "due") setMenu(next);
  }
  function finish(card: ShownCard, change: CardChange | null, byKey: boolean) {
    if (byKey && editing) returnTo.current = `[data-row="${CSS.escape(card.id)}"] [data-cell=${editing.field}]`;
    setEditing(null);
    if (change) onEdit(card, change);
  }
  // A text field replaces its cell, so after Enter or Escape focus goes back to the cell once it returns.
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (!returnTo.current || editing) return;
    table.current?.querySelector<HTMLElement>(returnTo.current)?.focus();
    returnTo.current = null;
  });

  // One handler for all rows, so that rows need no functions of their own and seldom render again.
  function onClick(event: MouseEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const card = byId.get(target.closest<HTMLElement>("[data-row]")?.dataset.row ?? "");
    if (!card || card.pending || target.closest("input")) return;
    const button = target.closest<HTMLElement>("button");
    const field = button?.dataset.edit as Field | undefined;
    if (!button || !field) return openTask(card, event);
    if (field !== "due" || !event.detail) return edit(card.id, field, button);
    // A mouse click opens the calendar too. From the keyboard, typing the date is quicker.
    flushSync(() => edit(card.id, field, button));
    try {
      table.current?.querySelector<HTMLInputElement>("input[type=date]")?.showPicker();
    } catch {
      // The browser has no calendar to open. The field works without it.
    }
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const cell = event.target as HTMLElement;
    const row = cell.closest<HTMLElement>("[data-row]");
    if (!row || !cell.dataset.cell || event.metaKey || event.ctrlKey || event.altKey) return;
    let next: HTMLElement | null | undefined;
    if (event.key === "F2" && canEdit) {
      event.preventDefault();
      edit(row.dataset.row!, "title", cell);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
      next = all[all.indexOf(row) + (event.key === "ArrowDown" ? 1 : -1)]?.querySelector(`[data-cell=${cell.dataset.cell}]`);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const shown = [...row.querySelectorAll<HTMLElement>("[data-cell]")].filter((other) => other.offsetParent);
      next = shown[shown.indexOf(cell) + (event.key === "ArrowRight" ? 1 : -1)];
    } else return;
    event.preventDefault();
    next?.focus();
  }

  const composer = (columnId: string) => (
    <div className="max-w-md py-2 pl-2">
      <TaskComposer
        value={newTitle}
        onValueChange={onNewTitle}
        onCreate={(title) => onCreateTask(columnId, title)}
        onClose={() => onCompose(null)}
      />
    </div>
  );
  const menuCard = menu && byId.get(menu.id);

  return (
    <div>
      {sort && composingIn && composer(composingIn)}
      <table ref={table} onClick={onClick} onKeyDown={onKeyDown} className="w-full table-fixed border-separate border-spacing-0">
        <thead>
          <tr>
            {FIELDS.map(({ field, name, sort: by, className }) => {
              const sorted = by && sort?.field === by ? (sort.descending ? "descending" : "ascending") : undefined;
              const Arrow = sorted === "descending" ? ArrowDownIcon : ArrowUpIcon;
              return (
                <th
                  key={field}
                  scope="col"
                  aria-sort={sorted}
                  className={cn("sticky top-0 z-20 h-9 border-b bg-background p-0 text-left text-xs font-medium text-muted-foreground", className)}
                >
                  {by ? (
                    <button
                      type="button"
                      title={`Sort by ${name.toLowerCase()}`}
                      onClick={() => onSort(nextSort(sort, by))}
                      className={cn(
                        "group/sort flex h-full w-full items-center gap-1 rounded-sm px-2 -outline-offset-2 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                        field !== "title" && "max-md:px-1",
                      )}
                    >
                      <span className={cn("truncate", sorted && "text-foreground")}>{name}</span>
                      <Arrow
                        aria-hidden
                        className={cn(
                          "size-3.5 shrink-0 transition-opacity",
                          sorted ? "text-foreground" : "opacity-0 group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50",
                          !sorted && "max-md:hidden",
                        )}
                      />
                    </button>
                  ) : (
                    <span className="px-2">{name}</span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {/* One flat list, so that a task keeps its row, and the focus in it, when its status changes. */}
          {groups.flatMap(({ column, rows }) => [
            column && (
              <Line
                key={column.id}
                className="sticky top-9 z-10 border-b bg-background"
                title={
                  <span className="flex h-10 items-center justify-between gap-2 px-2 pt-2">
                    <span className="min-w-0 truncate font-semibold">
                      {column.name}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">{rows.length}</span>
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Add a task to ${column.name}`}
                        title="Add a task"
                        onClick={() => onCompose(column.id)}
                        className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <PlusIcon aria-hidden className="size-4" />
                      </button>
                    )}
                  </span>
                }
                heading
              />
            ),
            ...rows.map((card) => {
              const field = editing?.id === card.id ? editing.field : null;
              return (
                <Row
                  key={card.id}
                  card={card}
                  status={columns.find(({ id }) => id === card.columnId)?.name ?? ""}
                  boardKey={boardKey}
                  people={people}
                  labels={labels}
                  doneColumnId={doneColumnId}
                  canEdit={canEdit && !card.pending}
                  editing={field}
                  onFinish={field ? (change, byKey) => finish(card, change, byKey) : undefined}
                />
              );
            }),
            rows.length === 0 && (
              <Line
                key={`empty-${column?.id}`}
                title={<span className="block px-2 py-2 text-muted-foreground">No tasks</span>}
              />
            ),
            column && composingIn === column.id && <Line key={`new-${column.id}`} title={composer(column.id)} />,
          ])}
        </tbody>
      </table>

      {menu && menuCard && (
        <DropdownMenu open={editing === menu} onOpenChange={(open) => !open && setEditing(null)}>
          <DropdownMenuContent anchor={menu.cell} finalFocus={() => menu.cell} className="max-h-72 w-52">
            <CellMenu field={menu.field} card={menuCard} onEdit={(change) => onEdit(menuCard, change)} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** A row with something in its first cell only. */
function Line({ title, heading, className }: { title: ReactNode; heading?: boolean; className?: string }) {
  const First = heading ? "th" : "td";
  return (
    <tr>
      <First scope={heading ? "rowgroup" : undefined} className={cn("p-0 text-left", className)}>
        {title}
      </First>
      {FIELDS.slice(1).map(({ field }) => (
        <td key={field} className={cn("p-0", widths[field], className)} />
      ))}
    </tr>
  );
}

const CELL =
  "flex min-h-8 w-full min-w-0 items-center rounded-md px-2 text-left -outline-offset-2 scroll-mt-24 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring max-md:px-1";

interface RowProps {
  card: ShownCard;
  status: string;
  boardKey: string;
  people: Person[];
  labels: Label[];
  doneColumnId?: string;
  canEdit: boolean;
  editing: Field | null;
  onFinish?: (change: CardChange | null, byKey: boolean) => void;
}

const Row = memo(function Row({ card, status, boardKey, people, labels, doneColumnId, canEdit, editing, onFinish }: RowProps) {
  const key = `${boardKey}-${card.number}`;
  const attached = labels.filter(({ id }) => card.labelIds.includes(id));
  const assigned = people.filter(({ id }) => card.assigneeIds.includes(id));

  function cell(field: Field, name: string, value: string, content: ReactNode, empty: string) {
    return (
      <td className={cn("border-b p-0", widths[field])}>
        {canEdit ? (
          <button
            type="button"
            data-cell={field}
            data-edit={field}
            aria-label={`${name} of ${key}: ${value || "none"}`}
            aria-haspopup={field === "due" ? undefined : "menu"}
            aria-expanded={field === "due" ? undefined : editing === field}
            // On a phone the whole row opens the task, as these are too small to hit.
            className={cn(CELL, "hover:bg-foreground/8 aria-expanded:bg-foreground/8 max-md:pointer-events-none")}
          >
            {value ? (
              content
            ) : (
              <span className="truncate text-xs text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 max-md:hidden">
                {empty}
              </span>
            )}
          </button>
        ) : (
          <span className={CELL}>{content}</span>
        )}
      </td>
    );
  }

  return (
    <tr
      data-row={card.id}
      className={cn(
        "group/row transition-colors duration-150",
        card.pending ? "opacity-60" : "cursor-pointer hover:bg-accent active:bg-accent/70",
        editing && "bg-accent",
      )}
    >
      <td className="relative border-b p-0">
        {editing === "title" && onFinish ? (
          <TextCell
            label={`Title of ${key}`}
            value={card.title}
            maxLength={500}
            onDone={(input, byKey) => {
              const title = input?.value.trim();
              onFinish(title && title !== card.title ? { title } : null, byKey);
            }}
          />
        ) : (
          <>
            <button
              type="button"
              data-task={card.pending ? undefined : card.id}
              data-cell="title"
              disabled={card.pending}
              className={cn(CELL, "max-lg:flex-col max-lg:items-start max-lg:justify-center max-lg:py-1.5 max-md:pl-2")}
            >
              <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">{card.pending ? "Saving" : key}</span>
              <span className="min-w-0 truncate max-lg:w-full max-md:line-clamp-2 max-md:whitespace-normal">{card.title}</span>
            </button>
            {canEdit && (
              <button
                type="button"
                data-edit="title"
                // F2 does this from the keyboard.
                tabIndex={-1}
                aria-label={`Rename ${key}`}
                title="Rename (F2)"
                className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md border bg-background text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 hover:text-foreground max-md:hidden"
              >
                <PencilIcon aria-hidden className="size-3.5" />
              </button>
            )}
          </>
        )}
      </td>
      {cell("status", "Status", status, <span className="truncate">{status}</span>, "")}
      {labels.length ? (
        cell(
          "labels",
          "Labels",
          attached.map(({ name }) => name).join(", "),
          <span className="flex min-w-0 gap-2.5 overflow-hidden">
            {attached.map((label) => (
              <LabelChip key={label.id} label={label} />
            ))}
          </span>,
          "Add labels",
        )
      ) : (
        <td className={cn("border-b p-0", widths.labels)} />
      )}
      {editing === "due" && onFinish ? (
        <td className={cn("border-b p-0", widths.due)}>
          <TextCell
            label={`Due date of ${key}`}
            type="date"
            min="2000-01-01"
            max="2999-12-31"
            value={card.dueDate ?? ""}
            onDone={(input, byKey) => {
              // A half-typed date reads as empty but is not valid, and must not clear the old one.
              const dueDate = input?.value || null;
              onFinish(input?.validity.valid && dueDate !== card.dueDate ? { dueDate } : null, byKey);
            }}
          />
        </td>
      ) : (
        cell("due", "Due date", card.dueDate ?? "", <DueDate card={card} doneColumnId={doneColumnId} />, "Set date")
      )}
      {cell(
        "priority",
        "Priority",
        card.priority === "none" ? "" : PRIORITY_NAMES[card.priority],
        card.priority !== "none" && (
          <span className="flex items-center gap-1.5">
            <span className="flex text-muted-foreground">
              <PriorityIcon priority={card.priority} />
            </span>
            <span aria-hidden className="text-xs max-lg:hidden">
              {PRIORITY_NAMES[card.priority]}
            </span>
          </span>
        ),
        "Set",
      )}
      {cell("assignees", "Assignees", assigned.map(({ name }) => name).join(", "), <Assignees ids={card.assigneeIds} people={people} />, "Assign")}
    </tr>
  );
});

/** A field that takes the cell's place. Enter or leaving it saves, and Escape does not. */
function TextCell({
  label,
  value,
  onDone,
  ...props
}: {
  label: string;
  value: string;
  type?: "date";
  min?: string;
  max?: string;
  maxLength?: number;
  onDone: (input: HTMLInputElement | null, byKey: boolean) => void;
}) {
  return (
    <Input
      autoFocus
      aria-label={label}
      defaultValue={value}
      onFocus={(event) => props.type !== "date" && event.target.select()}
      onBlur={(event) => onDone(event.target, false)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        onDone(event.key === "Enter" ? event.currentTarget : null, true);
      }}
      className={cn("h-8 bg-background", props.type === "date" && "px-1 text-xs")}
      {...props}
    />
  );
}

function CellMenu({ field, card, onEdit }: { field: Field; card: ShownCard; onEdit: (change: CardChange) => void }) {
  const { columns, people, labels } = useBoard();
  if (field === "status") {
    return (
      <DropdownMenuRadioGroup value={card.columnId} onValueChange={(columnId: string) => onEdit({ columnId })}>
        {columns.map(({ id, name }) => (
          <DropdownMenuRadioItem key={id} value={id} closeOnClick>
            <span className="truncate">{name}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    );
  }
  if (field === "priority") {
    return (
      <DropdownMenuRadioGroup value={card.priority} onValueChange={(priority: Priority) => onEdit({ priority })}>
        {[...PRIORITIES].reverse().map((priority) => (
          <DropdownMenuRadioItem key={priority} value={priority} closeOnClick>
            {PRIORITY_NAMES[priority]}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    );
  }
  if (field === "assignees") {
    return people.map(({ id, name }) => (
      <DropdownMenuCheckboxItem
        key={id}
        closeOnClick={false}
        checked={card.assigneeIds.includes(id)}
        onCheckedChange={(assigned) => onEdit({ userId: id, assigned })}
      >
        <span className="truncate">{name}</span>
      </DropdownMenuCheckboxItem>
    ));
  }
  return labels.map((label) => (
    <DropdownMenuCheckboxItem
      key={label.id}
      closeOnClick={false}
      checked={card.labelIds.includes(label.id)}
      onCheckedChange={(checked) =>
        onEdit({ labelIds: checked ? [...card.labelIds, label.id] : card.labelIds.filter((id) => id !== label.id) })
      }
    >
      <LabelChip label={label} />
    </DropdownMenuCheckboxItem>
  ));
}
