"use client";

import { ArrowDownIcon, ArrowUpIcon, CheckIcon, MinusIcon, PencilIcon, PlusIcon } from "lucide-react";
import { type ComponentProps, type KeyboardEvent, memo, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DropdownMenu, DropdownMenuContent } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { returnFocus } from "@/lib/return-focus";
import { nextSort, type Sort, sortCards, type SortField } from "@/lib/sort";
import type { BulkChange, TaskChange } from "@/lib/task-change";
import { cn } from "@/lib/utils";
import type { BoardColumn, Label, Person } from "@/services/boards";
import { type ShownCard, useBoard } from "./board-context";
import { BulkBar } from "./bulk-bar";
import { CellMenu, type MenuField } from "./cell-menu";
import { TaskComposer } from "./composer";
import { Assignees, DueDate, LabelChip, PRIORITY_NAMES, PriorityIcon } from "./task-bits";

interface Props {
  columns: BoardColumn[];
  cards: ShownCard[];
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  onEdit: (card: ShownCard, change: TaskChange) => void;
  onEditMany: (cards: ShownCard[], change: BulkChange) => void;
  composingIn: string | null;
  onCompose: (columnId: string | null) => void;
  newTitle: string;
  onNewTitle: (title: string) => void;
  onCreateTask: (columnId: string, title: string) => void;
}

type Field = "title" | "due" | MenuField;

/** Columns appear as the window gets room for them. A phone keeps what a card shows. */
const FIELDS: { field: Field; name: string; sort?: SortField; className: string }[] = [
  { field: "title", name: "Task", sort: "title", className: "" },
  { field: "status", name: "Status", sort: "status", className: "w-32 max-lg:hidden" },
  { field: "labels", name: "Labels", className: "w-36 max-xl:hidden" },
  { field: "due", name: "Due", sort: "due", className: "w-24 max-md:w-19" },
  { field: "priority", name: "Priority", sort: "priority", className: "w-24 max-lg:w-20 max-md:w-14" },
  { field: "assignees", name: "Assignees", sort: "assignee", className: "w-28 max-lg:w-26 max-md:w-17" },
];
const widths = Object.fromEntries(FIELDS.map(({ field, className }) => [field, className])) as Record<Field, string>;

interface Editing<F = Field> {
  id: string;
  field: F;
  /** The cell's button, which the menu opens from. */
  cell: HTMLElement;
  /** The rows as they stood. They stay put until the edit is done, even if it changes their order. */
  order: string[];
}

/** Tasks as a table: in the board's columns, or sorted as one list. Cells are edited in place. */
export function ListView(props: Props) {
  const { columns, cards, sort, onSort, onEdit, onEditMany, composingIn, onCompose, newTitle, onNewTitle, onCreateTask } = props;
  const { boardKey, canEdit, people, labels, doneColumnId, cards: allCards, openTask } = useBoard();
  const [started, setEditing] = useState<Editing | null>(null);
  const table = useRef<HTMLTableElement>(null);
  // Kept while the menu fades out, so that its content does not vanish first.
  const [menu, setMenu] = useState<Editing<MenuField> | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  /** Where a range starts, and where focus goes when the selection is cleared. */
  const lastTicked = useRef<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  const byId = new Map(allCards.map((card) => [card.id, card]));
  // Someone else may delete the task meanwhile, which ends the edit.
  const editing = started && byId.has(started.id) ? started : null;
  let rows = editing ? editing.order.flatMap((id) => byId.get(id) ?? []) : cards;
  if (sort && !editing) rows = [...sortCards(rows.filter((c) => !c.pending), sort, columns, people), ...rows.filter((c) => c.pending)];
  const groups = sort
    ? [{ column: null, rows }]
    : columns.map((column) => ({ column, rows: rows.filter(({ columnId }) => columnId === column.id) }));

  const shown = groups.flatMap((group) => group.rows);
  // A task that a filter hides is not selected, so that nothing changes out of sight.
  const chosen = shown.filter(({ id, pending }) => ticked.has(id) && !pending);

  function tick(ids: string[], on: boolean) {
    setTicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  /** With Shift, every task from the last one ticked to this one follows it. */
  function toggle(id: string, range: boolean) {
    const ids = shown.map((card) => card.id);
    const [from, to] = [ids.indexOf(lastTicked.current ?? ""), ids.indexOf(id)];
    tick(range && from >= 0 ? ids.slice(Math.min(from, to), Math.max(from, to) + 1) : [id], !ticked.has(id));
    lastTicked.current = id;
  }
  function archiveChosen() {
    // Focus goes to the task that takes their place.
    const after = shown.slice(shown.indexOf(chosen[0]!)).find(({ id }) => !ticked.has(id));
    lastTicked.current = (after ?? shown.findLast(({ id }) => !ticked.has(id)))?.id ?? null;
    onEditMany(chosen, { archived: true });
    setTicked(new Set());
  }
  // The bar goes away with the selection, and focus with it if it was in there.
  const hadChosen = useRef(false);
  useEffect(() => {
    if (chosen.length || !hadChosen.current) {
      hadChosen.current = chosen.length > 0;
      return;
    }
    hadChosen.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    const box = (row: string) => table.current?.querySelector<HTMLElement>(`${row} input[type=checkbox]`);
    (box(`[data-row="${CSS.escape(lastTicked.current ?? "")}"]`) ?? box("thead"))?.focus();
  }, [chosen.length]);

  function edit(id: string, field: Field, cell: HTMLElement) {
    const at = { id, cell, order: shown.map((card) => card.id) };
    if (field === "title" || field === "due") return setEditing({ ...at, field });
    // The same object in both, which is how the menu knows that it is open.
    const next = { ...at, field };
    setEditing(next);
    setMenu(next);
  }
  function finish(card: ShownCard, change: TaskChange | null, byKey: boolean) {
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
    if (!card || card.pending) return;
    if (target.closest("[data-cell=select]")) return toggle(card.id, event.shiftKey);
    if (target.closest("input")) return;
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
    if (event.key.toLowerCase() === "x" && canEdit) {
      event.preventDefault();
      toggle(row.dataset.row!, event.shiftKey);
      return;
    }
    if (event.key.toLowerCase() === "e" && chosen.length) {
      event.preventDefault();
      bar.current?.querySelector("button")?.focus();
      return;
    }
    if (event.key === "Escape" && chosen.length) {
      event.preventDefault();
      setTicked(new Set());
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
  /** Ticks all of these, or none if they all are already. */
  const tickAll = (cards: ShownCard[], label: string) => {
    const ids = cards.filter(({ pending }) => !pending).map(({ id }) => id);
    const count = ids.filter((id) => ticked.has(id)).length;
    const all = count > 0 && count === ids.length;
    return ids.length > 0 && <Tick aria-label={label} checked={all} mixed={count > 0 && !all} onChange={() => tick(ids, !all)} />;
  };

  return (
    <div className={cn(chosen.length > 0 && "md:pb-16")}>
      <span aria-live="polite" className="sr-only">
        {chosen.length > 0 && `${chosen.length} selected. Press E for actions.`}
      </span>
      {sort && composingIn && composer(composingIn)}
      <div className="overflow-x-clip rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
      <table ref={table} onClick={onClick} onKeyDown={onKeyDown} className="w-full table-fixed border-separate border-spacing-0">
        <thead>
          <tr>
            {canEdit && (
              <th scope="col" className={cn(SELECT, "sticky top-0 z-20 h-9.5 border-b bg-sidebar/90 p-0 backdrop-blur-md [@media(prefers-reduced-transparency:reduce)]:bg-sidebar [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none")}>
                {tickAll(shown, "Select all tasks")}
              </th>
            )}
            {FIELDS.map(({ field, name, sort: by, className }) => {
              const sorted = by && sort?.field === by ? (sort.descending ? "descending" : "ascending") : undefined;
              const Arrow = sorted === "descending" ? ArrowDownIcon : ArrowUpIcon;
              return (
                <th
                  key={field}
                  scope="col"
                  aria-sort={sorted}
                  className={cn(
                    "sticky top-0 z-20 h-9.5 border-b bg-sidebar/90 p-0 text-left text-[11.5px] font-semibold text-muted-foreground backdrop-blur-md [@media(prefers-reduced-transparency:reduce)]:bg-sidebar [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none",
                    className,
                  )}
                >
                  {by ? (
                    <button
                      type="button"
                      title={`Sort by ${name.toLowerCase()}`}
                      onClick={() => onSort(nextSort(sort, by))}
                      className={cn(
                        "group/sort flex h-full w-full items-center gap-1 rounded-[7px] px-2.5 -outline-offset-2 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                        field !== "title" && "max-md:px-1.5",
                      )}
                    >
                      <span className={cn("truncate", sorted && "text-foreground")}>{name}</span>
                      <Arrow
                        aria-hidden
                        className={cn(
                          "size-3.5 shrink-0 transition-opacity",
                          sorted ? "text-primary-text" : "opacity-0 group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50",
                          !sorted && "max-md:hidden",
                        )}
                      />
                    </button>
                  ) : (
                    <span className="px-2.5">{name}</span>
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
                className="sticky top-[2.375rem] z-10 border-b bg-column/85 backdrop-blur-sm [@media(prefers-reduced-transparency:reduce)]:bg-column [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none"
                select={canEdit ? tickAll(rows, `Select all tasks in ${column.name}`) : undefined}
                title={
                  <span className="flex h-10 items-center justify-between gap-2 px-2.5">
                    <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                      <span className="truncate">{column.name}</span>
                      <span className="shrink-0 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] leading-none font-medium text-muted-foreground tabular-nums">
                        {rows.length}
                      </span>
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Add a task to ${column.name}`}
                        title="Add a task"
                        onClick={() => onCompose(column.id)}
                        className="grid size-6.5 shrink-0 place-items-center rounded-[7px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring dark:hover:bg-white/[0.1]"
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
                  selected={canEdit ? ticked.has(card.id) : undefined}
                  onFinish={field ? (change, byKey) => finish(card, change, byKey) : undefined}
                />
              );
            }),
            rows.length === 0 && (
              <Line
                key={`empty-${column?.id}`}
                select={canEdit ? null : undefined}
                title={<span className="block px-2.5 py-3 text-[13px] text-muted-foreground">No tasks</span>}
              />
            ),
            column && composingIn === column.id && <Line key={`new-${column.id}`} select={canEdit ? null : undefined} title={composer(column.id)} />,
          ])}
        </tbody>
      </table>
      </div>

      {menu && menuCard && (
        <DropdownMenu open={editing === menu} onOpenChange={(open) => !open && setEditing(null)}>
          <DropdownMenuContent anchor={menu.cell} finalFocus={() => returnFocus(menu.cell)} className="max-h-72 w-52">
            <CellMenu field={menu.field} cards={[menuCard]} onEdit={(change) => onEdit(menuCard, change)} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {chosen.length > 0 && (
        <BulkBar
          ref={bar}
          cards={chosen}
          onEdit={(change) => onEditMany(chosen, change)}
          onArchive={archiveChosen}
          onClear={() => setTicked(new Set())}
        />
      )}
    </div>
  );
}

/** Too narrow a target for a phone, whose rows need the room. */
const SELECT = "relative w-9 max-md:hidden";

/** A checkbox that fills its cell, so that it is easy to hit. */
function Tick({ mixed = false, ...props }: Omit<ComponentProps<"input">, "ref" | "type" | "className"> & { mixed?: boolean }) {
  return (
    <>
      <input
        type="checkbox"
        ref={(input) => {
          if (input) input.indeterminate = mixed;
        }}
        className="peer absolute inset-0 size-full cursor-pointer opacity-0"
        {...props}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 grid size-4 -translate-1/2 place-items-center rounded-[5px] border border-muted-foreground/60 transition-colors duration-100 peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-indeterminate:border-primary peer-indeterminate:bg-primary peer-indeterminate:text-primary-foreground peer-hover:border-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
      >
        {mixed ? <MinusIcon className="size-3" strokeWidth={3} /> : props.checked && <CheckIcon className="size-3" strokeWidth={3} />}
      </span>
    </>
  );
}

/** A row with something in its first cells only. Leave `select` out if the table has no checkboxes. */
function Line({ title, select, heading, className }: { title: ReactNode; select?: ReactNode; heading?: boolean; className?: string }) {
  const First = heading ? "th" : "td";
  return (
    <tr>
      {select !== undefined && <td className={cn("p-0", SELECT, className)}>{select}</td>}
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
  "flex min-h-9.5 w-full min-w-0 items-center rounded-[7px] px-2.5 text-left -outline-offset-2 scroll-mt-32 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring max-md:px-1.5";

interface RowProps {
  card: ShownCard;
  status: string;
  boardKey: string;
  people: Person[];
  labels: Label[];
  doneColumnId?: string;
  canEdit: boolean;
  editing: Field | null;
  /** Undefined if tasks cannot be selected here. */
  selected?: boolean;
  onFinish?: (change: TaskChange | null, byKey: boolean) => void;
}

const Row = memo(function Row({ card, status, boardKey, people, labels, doneColumnId, canEdit, editing, selected, onFinish }: RowProps) {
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
        card.pending ? "opacity-60" : "cursor-pointer hover:bg-foreground/[0.025] active:bg-foreground/[0.045]",
        editing && "bg-foreground/[0.035]",
        selected && "bg-primary/[0.07] hover:bg-primary/[0.1] active:bg-primary/[0.14]",
      )}
    >
      {selected !== undefined && (
        <td className={cn("border-b p-0 select-none", SELECT)}>
          {!card.pending && <Tick readOnly data-cell="select" aria-label={`Select ${key}`} title="Select (X)" checked={selected} />}
        </td>
      )}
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
              <span className="w-[4.75rem] shrink-0 font-mono text-[11.5px] font-medium text-muted-foreground tabular-nums">
                {card.pending ? "Saving" : key}
              </span>
              <span className="min-w-0 truncate text-[13.5px] font-medium max-lg:w-full max-md:line-clamp-2 max-md:whitespace-normal">
                {card.title}
              </span>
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
