"use client";

import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, CheckIcon, EllipsisIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { type KeyboardEvent, memo, type MouseEvent, type ReactNode, useEffect, useMemo, useOptimistic, useRef, useState } from "react";
import { addRowAction, deleteColumnAction, deleteRowAction, moveColumnAction, moveRowAction, setCellAction } from "@/app/w/[slug]/b/[key]/docs/actions";
import { ErrorBanner } from "@/components/board/task-bits";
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useMutation } from "@/hooks/use-mutation";
import {
  type CellValue,
  cellText,
  type ColumnType,
  filterRows,
  MAX_CELL,
  MAX_COLUMNS,
  MAX_DATE,
  MAX_ROWS,
  MIN_DATE,
  readCell,
  readLink,
  sortRows,
  type TableColumn,
  type TableData,
  type TablePerson,
  type TableRow,
  type TableSort,
} from "@/lib/page-table";
import { returnFocus } from "@/lib/return-focus";
import { cn } from "@/lib/utils";
import { ColumnDialog } from "./column-dialog";

/** How many rows are drawn at first. Each holds many controls, so a long table would be slow to open. */
const STEP = 200;

interface Props {
  slug: string;
  pageId: string;
  title: string;
  table: TableData;
  canEdit: boolean;
}

interface Editing {
  rowId: string;
  columnId: string;
  /** Opens a menu from this cell. Text is typed in the cell itself. */
  menuAt: HTMLElement | null;
  /** The rows as they stood. They stay put until the edit is done, even if it changes their order. */
  order: string[];
}

const hasMenu = (type: ColumnType): boolean => type === "select" || type === "person";
const cellAt = (rowId: string, columnId: string): string => `[data-row="${CSS.escape(rowId)}"] [data-cell="${CSS.escape(columnId)}"]`;

/** The same object for as long as what it holds stays the same, so that a save does not draw every row again. */
function useSteady<T>(value: T): T {
  const text = JSON.stringify(value);
  return useMemo(() => JSON.parse(text) as T, [text]);
}

/** A table whose cells are edited in place. Keys work as in a board's list view. */
export function TableView({ slug, pageId, title, table, canEdit }: Props) {
  const { mutate, pending, error, dismiss } = useMutation();
  /** Apart from the rest, as leaving a cell for the Add row button saves that cell first. */
  const adding = useMutation();
  const columns = useSteady(table.columns);
  const people = useSteady(table.people);
  const [rows, showCell] = useOptimistic(table.rows, (current, { rowId, columnId, value }: { rowId: string; columnId: string; value: CellValue | null }) =>
    current.map((row) => {
      if (row.id !== rowId) return row;
      const cells = { ...row.cells };
      if (value === null) delete cells[columnId];
      else cells[columnId] = value;
      return { ...row, cells };
    }),
  );
  const [sort, setSort] = useState<TableSort | null>(null);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(STEP);
  /** New rows stay in sight, whatever the filter says. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [started, setEditing] = useState<Editing | null>(null);
  // These two are kept while their menu or question fades out, so that its content does not vanish first.
  const [menu, setMenu] = useState<Editing | null>(null);
  const [rowMenu, setRowMenu] = useState<{ rowId: string; at: HTMLElement; open: boolean } | null>(null);
  const [asking, setAsking] = useState<{ about: "row" | "column"; id: string; open: boolean } | null>(null);
  const [dialog, setDialog] = useState<{ columnId: string | null; open: boolean; count: number }>({ columnId: null, open: false, count: 0 });
  /** What was typed but cannot be kept. */
  const [refused, setRefused] = useState<string>();
  const body = useRef<HTMLTableElement>(null);
  const addRowButton = useRef<HTMLButtonElement>(null);
  const region = useRef<HTMLDivElement>(null);
  /** A cell to focus once it is there. `wait` is for one whose row is still on its way. */
  const returnTo = useRef<{ cell: string; wait?: boolean } | null>(null);
  /** Where focus goes when a question closes. */
  const focusAfter = useRef<HTMLElement | null>(null);

  const byId = new Map(rows.map((row) => [row.id, row]));
  const columnOf = (id: string | undefined) => columns.find((column) => column.id === id);
  // Someone else may delete the row or column meanwhile, which ends the edit. A new row may still be on its way.
  const editing = started && byId.has(started.rowId) && columnOf(started.columnId) ? started : null;
  const filtering = filter.trim() !== "";
  let shown: TableRow[];
  if (editing) {
    const kept = editing.order.flatMap((id) => byId.get(id) ?? []);
    shown = editing.order.includes(editing.rowId) ? kept : insertNew(kept, rows, editing.rowId);
  } else {
    const found = filtering ? new Set(filterRows(rows, filter, columns, people).map(({ id }) => id)) : null;
    shown = sortRows(found ? rows.filter(({ id }) => found.has(id) || added.has(id)) : rows, sort, columns, people);
  }
  const drawn = shown.length > limit ? shown.filter(({ id }, index) => index < limit || added.has(id)) : shown;

  // A text field replaces its cell, so after Enter or Escape focus goes back to the cell once it returns.
  useEffect(() => {
    if (!returnTo.current || editing) return;
    const cell = body.current?.querySelector<HTMLElement>(returnTo.current.cell);
    if (!cell && returnTo.current.wait) return;
    // A filter may have hidden the row now that it has changed.
    (cell ?? region.current)?.focus();
    returnTo.current = null;
  });
  /** As of now, for when a new row arrives. */
  const latest = useRef({ editing: false, order: [] as string[] });
  useEffect(() => {
    latest.current = { editing: editing !== null, order: shown.map(({ id }) => id) };
  });

  function save(rowId: string, column: TableColumn, value: CellValue | null): void {
    if ((byId.get(rowId)?.cells[column.id] ?? null) === value) return;
    setRefused(undefined);
    mutate(() => setCellAction(slug, { pageId, rowId, columnId: column.id, value }), {
      optimistic: () => showCell({ rowId, columnId: column.id, value }),
      explain: (reason) => (typeof value === "string" && !hasMenu(column.type) ? `${reason} “${shorten(value)}” was not saved.` : reason),
    });
  }
  function edit(rowId: string, column: TableColumn, cell: HTMLElement): void {
    if (column.type === "checkbox") return save(rowId, column, byId.get(rowId)?.cells[column.id] ? null : true);
    const next = { rowId, columnId: column.id, menuAt: hasMenu(column.type) ? cell : null, order: shown.map(({ id }) => id) };
    returnTo.current = null;
    setEditing(next);
    if (next.menuAt) setMenu(next);
  }
  function addRow(aboveId: string | null = null): void {
    if (adding.pending) return;
    setRefused(undefined);
    adding.mutate(() => addRowAction(slug, { pageId, aboveId }), {
      onSuccess: ({ row }) => {
        if (!row) return;
        setAdded((current) => new Set(current).add(row.id));
        const first = columns[0];
        // Someone who has gone on to something else is left there.
        const active = document.activeElement;
        const idle = !active || active === document.body || active.closest("[data-add-row], [data-menu], [data-slot=dropdown-menu-content]");
        if (!first || !idle || latest.current.editing) return;
        // Ready to type, if the first column takes typing.
        if (hasMenu(first.type) || first.type === "checkbox") returnTo.current = { cell: cellAt(row.id, first.id), wait: true };
        else setEditing({ rowId: row.id, columnId: first.id, menuAt: null, order: latest.current.order });
      },
    });
  }
  function moveRow(rowId: string, by: 1 | -1): void {
    const other = rows[rows.findIndex(({ id }) => id === rowId) + by]?.id;
    if (!other) return;
    mutate(() => moveRowAction(slug, { pageId, rowId, aboveId: by === 1 ? other : null, belowId: by === -1 ? other : null }));
  }
  function askColumn(columnId: string | null): void {
    setDialog(({ count }) => ({ columnId, open: true, count: count + 1 }));
  }
  const rowButton = (id: string | undefined) => (id ? body.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"] [data-menu]`) : null) ?? null;
  const columnButton = (id: string | undefined) => (id ? body.current?.querySelector<HTMLElement>(`[data-column="${CSS.escape(id)}"]`) : null) ?? null;
  function ask(about: "row" | "column", id: string): void {
    focusAfter.current = about === "row" ? rowButton(id) : columnButton(id);
    setAsking({ about, id, open: true });
  }
  function removeAsked(): void {
    if (!asking) return;
    const { about, id } = asking;
    // What had focus is about to go, so its neighbour gets it.
    const all = about === "row" ? drawn : columns;
    const at = all.findIndex((one) => one.id === id);
    const neighbour = (all[at + 1] ?? all[at - 1])?.id;
    focusAfter.current = about === "row" ? rowButton(neighbour) : columnButton(neighbour);
    setAsking({ ...asking, open: false });
    mutate(() => (about === "row" ? deleteRowAction(slug, { pageId, rowId: id }) : deleteColumnAction(slug, { pageId, columnId: id })));
  }
  // One handler for all rows, so that rows need no functions of their own and seldom render again.
  function onClick(event: MouseEvent<HTMLElement>): void {
    const target = event.target as HTMLElement;
    const rowId = target.closest<HTMLElement>("[data-row]")?.dataset.row;
    const button = target.closest<HTMLElement>("button");
    if (!rowId || !button) return;
    if (button.dataset.menu !== undefined) return setRowMenu({ rowId, at: button, open: true });
    const column = columnOf(button.dataset.edit);
    if (column) edit(rowId, column, button);
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    const cell = event.target as HTMLElement;
    const row = cell.closest<HTMLElement>("[data-row]");
    if (!row || !cell.dataset.cell || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "F2") {
      const column = canEdit && columnOf(cell.dataset.cell);
      if (!column) return;
      event.preventDefault();
      return edit(row.dataset.row!, column, cell);
    }
    let next: HTMLElement | null | undefined;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
      next = all[all.indexOf(row) + (event.key === "ArrowDown" ? 1 : -1)]?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(cell.dataset.cell)}"]`);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const all = [...row.querySelectorAll<HTMLElement>("[data-cell]")];
      next = all[all.indexOf(cell) + (event.key === "ArrowRight" ? 1 : -1)];
    } else return;
    event.preventDefault();
    next?.focus();
  }

  const menuColumn = columnOf(menu?.columnId);
  const menuRow = byId.get(menu?.rowId ?? "");
  const askedColumn = asking?.about === "column" ? columnOf(asking.id) : undefined;
  const atRow = rows.findIndex(({ id }) => id === rowMenu?.rowId);
  const inOrder = !sort && !filtering;

  return (
    <div className="grid min-w-0 gap-3" data-saving={pending || adding.pending || undefined}>
      <ErrorBanner
        message={refused ?? error ?? adding.error}
        onDismiss={() => {
          setRefused(undefined);
          dismiss();
          adding.dismiss();
        }}
      />
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Input
            type="search"
            aria-label="Filter rows"
            placeholder="Filter rows"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setAdded(new Set());
            }}
            className="w-56 max-sm:w-full"
          />
          <p aria-live="polite" className="text-[12.5px] text-muted-foreground tabular-nums">
            {filtering ? `${shown.length} of ${count(rows.length)}` : count(rows.length)}
          </p>
        </div>
      )}
      <div className="@container min-w-0">
        {/* Takes focus, so that the arrow keys can scroll it when there is nothing in it to edit. */}
        <div ref={region} role="region" aria-label={`${title}, table`} tabIndex={0} className="plank-scroll scroll-pr-10 scroll-pl-48 overflow-x-auto rounded-2xl @max-xl:scroll-pl-36 border border-border/80 bg-card shadow-(--card-shadow) outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table ref={body} onClick={onClick} onKeyDown={onKeyDown} className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                {columns.map((column, index) => {
                  const sorted = sort?.columnId === column.id ? (sort.descending ? "descending" : "ascending") : undefined;
                  const Arrow = sorted === "descending" ? ArrowDownIcon : ArrowUpIcon;
                  return (
                    <th key={column.id} scope="col" aria-sort={sorted} className={cn("h-9.5 border-b bg-sidebar p-0 text-left text-[11.5px] font-semibold text-muted-foreground", WIDTHS[column.type], index === 0 && FIRST)}>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          data-column={column.id}
                          aria-label={`${column.name}, column options`}
                          className="flex h-full min-h-9.5 w-full pointer-coarse:min-h-11 items-center gap-1 px-2.5 text-left -outline-offset-2 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-foreground/8"
                        >
                          <span className={cn("max-w-60 truncate", sorted && "text-foreground", column.type === "number" && "ml-auto")}>{column.name}</span>
                          {sorted && <Arrow aria-hidden className="size-3.5 shrink-0 text-primary-text" />}
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="w-48">
                          <DropdownMenuItem onClick={() => setSort({ columnId: column.id, descending: false })}>
                            <ArrowUpIcon /> Sort ascending
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setSort({ columnId: column.id, descending: true })}>
                            <ArrowDownIcon /> Sort descending
                          </DropdownMenuItem>
                          {sorted && (
                            <DropdownMenuItem onClick={() => setSort(null)}>
                              <XIcon /> Clear sort
                            </DropdownMenuItem>
                          )}
                          {canEdit && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => askColumn(column.id)}>
                                <PencilIcon /> Edit column
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={index === 0}
                                onClick={() => mutate(() => moveColumnAction(slug, { pageId, columnId: column.id, aboveId: null, belowId: columns[index - 1]!.id }))}
                              >
                                <ArrowLeftIcon /> Move left
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={index === columns.length - 1}
                                onClick={() => mutate(() => moveColumnAction(slug, { pageId, columnId: column.id, aboveId: columns[index + 1]!.id, belowId: null }))}
                              >
                                <ArrowRightIcon /> Move right
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" disabled={columns.length === 1} onClick={() => ask("column", column.id)}>
                                <Trash2Icon /> Delete column
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </th>
                  );
                })}
                {canEdit && (
                  <th scope="col" className="sticky right-0 z-10 h-9.5 w-10 border-b bg-sidebar p-0">
                    <button
                      type="button"
                      aria-label="Add column"
                      title="Add column"
                      disabled={columns.length >= MAX_COLUMNS}
                      onClick={() => askColumn(null)}
                      className="grid h-9.5 w-10 place-items-center pointer-coarse:h-11 text-muted-foreground -outline-offset-2 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40"
                    >
                      <PlusIcon aria-hidden className="size-4" />
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {drawn.map((row) => {
                const column = editing?.rowId === row.id ? columnOf(editing.columnId) : undefined;
                return (
                  <Row
                    key={row.id}
                    row={row}
                    columns={columns}
                    people={people}
                    canEdit={canEdit}
                    editing={column?.id ?? null}
                    onDone={
                      column && !editing?.menuAt
                        ? (value, byKey, problem) => {
                            if (byKey) returnTo.current = { cell: cellAt(row.id, column.id) };
                            setEditing(null);
                            if (problem) setRefused(problem);
                            else if (value !== undefined) save(row.id, column, value);
                          }
                        : undefined
                    }
                  />
                );
              })}
              {drawn.length === 0 && (
                <tr>
                  <td colSpan={columns.length + (canEdit ? 1 : 0)} className="px-2.5 py-3 text-muted-foreground">
                    {filtering ? "No rows match." : "No rows yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <Button ref={addRowButton} data-add-row="" variant="ghost" size="sm" className="text-muted-foreground aria-disabled:opacity-50" aria-disabled={adding.pending} disabled={rows.length >= MAX_ROWS} onClick={() => addRow()}>
            <PlusIcon /> Add row
          </Button>
        )}
        {shown.length > drawn.length && (
          <Button variant="outline" size="sm" onClick={() => setLimit(limit + STEP)}>
            Show {Math.min(STEP, shown.length - drawn.length)} more of {count(shown.length)}
          </Button>
        )}
      </div>

      {menu?.menuAt && menuColumn && menuRow && (
        <DropdownMenu open={editing === menu} onOpenChange={(open) => !open && setEditing(null)}>
          <DropdownMenuContent anchor={menu.menuAt} finalFocus={() => returnFocus(menu.menuAt)} className="max-h-72 w-52">
            <Choices
              column={menuColumn}
              people={people}
              value={menuRow.cells[menuColumn.id]}
              onChoose={(value) => save(menuRow.id, menuColumn, value)}
              onEditChoices={() => askColumn(menuColumn.id)}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {rowMenu && (
        <DropdownMenu open={rowMenu.open} onOpenChange={(open) => !open && setRowMenu({ ...rowMenu, open: false })}>
          <DropdownMenuContent anchor={rowMenu.at} align="end" finalFocus={() => returnFocus(rowMenu.at)} className="w-44">
            <DropdownMenuItem disabled={rows.length >= MAX_ROWS} onClick={() => addRow(rowMenu.rowId)}>
              <PlusIcon /> Add row below
            </DropdownMenuItem>
            {/* A sorted or filtered table does not show the rows' own order. */}
            <DropdownMenuItem disabled={!inOrder || atRow <= 0} onClick={() => moveRow(rowMenu.rowId, -1)}>
              <ArrowUpIcon /> Move up
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!inOrder || atRow < 0 || atRow === rows.length - 1} onClick={() => moveRow(rowMenu.rowId, 1)}>
              <ArrowDownIcon /> Move down
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => ask("row", rowMenu.rowId)}>
              <Trash2Icon /> Delete row
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {asking && (
        <AlertDialog open={asking.open} onOpenChange={(open) => !open && setAsking({ ...asking, open: false })}>
          <AlertDialogContent finalFocus={() => focusAfter.current ?? addRowButton.current ?? true}>
            <AlertDialogHeader>
              <AlertDialogTitle>{asking.about === "row" ? "Delete this row?" : `Delete ${askedColumn?.name ?? "this column"}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                {asking.about === "row" ? "This deletes everything in it for everyone." : "This deletes the column and its value in every row."} It cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <Button variant="destructive" onClick={removeAsked}>
                {asking.about === "row" ? "Delete row" : "Delete column"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {/* If a colleague deletes the column, there is nothing left to edit. */}
      {dialog.count > 0 && (dialog.columnId === null || columnOf(dialog.columnId)) && (
        <ColumnDialog
          key={dialog.count}
          slug={slug}
          pageId={pageId}
          column={columnOf(dialog.columnId ?? undefined)}
          open={dialog.open}
          onClose={() => setDialog((current) => ({ ...current, open: false }))}
        />
      )}
    </div>
  );
}

const count = (rows: number): string => `${rows.toLocaleString("en-GB")} ${rows === 1 ? "row" : "rows"}`;
const shorten = (text: string): string => (text.length > 80 ? `${text.slice(0, 80)}…` : text);

/** Puts a row that was just added among rows whose order is being kept: after the one it follows, or last. */
function insertNew(kept: TableRow[], rows: TableRow[], id: string): TableRow[] {
  const at = rows.findIndex((row) => row.id === id);
  const above = kept.findIndex((row) => row.id === rows[at - 1]?.id);
  const next = [...kept];
  next.splice(above >= 0 ? above + 1 : kept.length, 0, rows[at]!);
  return next;
}

interface ChoicesProps {
  column: TableColumn;
  people: TablePerson[];
  value: CellValue | undefined;
  onChoose: (value: CellValue | null) => void;
  onEditChoices: () => void;
}

function Choices({ column, people, value, onChoose, onEditChoices }: ChoicesProps) {
  const choices = column.type === "person" ? people : column.options;
  return (
    <>
      <DropdownMenuRadioGroup value={value ?? null} onValueChange={(next: string) => onChoose(next)}>
        {choices.map(({ id, name }) => (
          <DropdownMenuRadioItem key={id} value={id} closeOnClick>
            <span className="truncate">{name}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {choices.length > 0 && (value !== undefined || column.type === "select") && <DropdownMenuSeparator />}
      {value !== undefined && (
        <DropdownMenuItem onClick={() => onChoose(null)}>
          <XIcon /> Clear
        </DropdownMenuItem>
      )}
      {column.type === "select" && (
        <DropdownMenuItem onClick={onEditChoices}>
          <PencilIcon /> Edit choices
        </DropdownMenuItem>
      )}
    </>
  );
}

const WIDTHS: Record<ColumnType, string> = {
  text: "min-w-48",
  number: "min-w-24",
  date: "min-w-32",
  checkbox: "min-w-20",
  select: "min-w-32",
  person: "min-w-36",
  link: "min-w-44",
};
/** Stays in view while the rest scrolls sideways, so that each row can be told apart. Narrow where there is little room. */
const FIRST = "sticky left-0 z-10 @max-xl:w-36 @max-xl:min-w-36 @max-xl:max-w-36 @max-xl:border-r";
const CELL = "flex min-h-9.5 pointer-coarse:min-h-11 w-full min-w-0 items-center px-2.5 py-1.5 text-left -outline-offset-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring";

/** Nothing for the value leaves the cell as it was. */
type Done = (value: CellValue | null | undefined, byKey: boolean, problem?: string) => void;

interface RowProps {
  row: TableRow;
  columns: TableColumn[];
  people: TablePerson[];
  canEdit: boolean;
  /** The ID of the column being edited. */
  editing: string | null;
  onDone?: Done;
}

const Row = memo(
  function Row({ row, columns, people, canEdit, editing, onDone }: RowProps) {
    const first = columns[0];
    const name = (first && cellText(first, row.cells[first.id], people)) || "untitled row";
    return (
      <tr data-row={row.id} className="group/row transition-colors last:[&>td]:border-b-0 hover:bg-foreground/[0.025]">
        {columns.map((column, index) => (
          <td key={column.id} className={cn("h-px border-b p-0 align-top", WIDTHS[column.type], index === 0 && cn(FIRST, "bg-card"))}>
            {editing === column.id && onDone ? (
              <TextCell label={`${column.name} of ${name}`} column={column} value={row.cells[column.id]} onDone={onDone} />
            ) : (
              <Cell column={column} value={row.cells[column.id]} people={people} rowName={name} canEdit={canEdit} open={editing === column.id} />
            )}
          </td>
        ))}
        {canEdit && (
          <td className="sticky right-0 w-10 border-b bg-card p-0 align-top">
            <button
              type="button"
              data-menu=""
              data-cell="menu"
              aria-haspopup="menu"
              aria-label={`Options for ${name}`}
              className="grid h-9.5 w-10 place-items-center pointer-coarse:h-11 text-muted-foreground -outline-offset-2 transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover/row:opacity-100 [@media(hover:hover)]:opacity-0"
            >
              <EllipsisIcon aria-hidden className="size-4" />
            </button>
          </td>
        )}
      </tr>
    );
  },
  (a, b) =>
    a.columns === b.columns &&
    a.people === b.people &&
    a.canEdit === b.canEdit &&
    a.editing === b.editing &&
    a.onDone === b.onDone &&
    a.row.id === b.row.id &&
    sameCells(a.row.cells, b.row.cells),
);

function sameCells(a: TableRow["cells"], b: TableRow["cells"]): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

interface CellProps {
  column: TableColumn;
  value: CellValue | undefined;
  people: TablePerson[];
  rowName: string;
  canEdit: boolean;
  /** Its menu is open. */
  open: boolean;
}

function Cell({ column, value, people, rowName, canEdit, open }: CellProps) {
  const text = cellText(column, value, people);
  const label = `${column.name} of ${rowName}: ${text || "empty"}`;
  if (column.type === "checkbox") {
    const box = (
      <span
        aria-hidden
        className={cn(
          "grid size-4 place-items-center rounded-[5px] border border-muted-foreground/60",
          value && "border-primary bg-primary text-primary-foreground",
        )}
      >
        {value && <CheckIcon className="size-3" strokeWidth={3} />}
      </span>
    );
    return canEdit ? (
      <button type="button" role="checkbox" aria-checked={value === true} aria-label={`${column.name} of ${rowName}`} data-cell={column.id} data-edit={column.id} className={cn(CELL, "h-full hover:bg-foreground/8")}>
        {box}
      </button>
    ) : (
      <span className={CELL}>
        {box}
        <span className="sr-only">{value ? "Yes" : "No"}</span>
      </span>
    );
  }
  // Checked when saved, and again here, as this is what would do harm.
  const href = column.type === "link" && value !== undefined ? readLink(String(value)) : null;
  if (href) {
    return (
      <span className={cn(CELL, "h-full gap-1 pr-1")}>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          data-cell={column.id}
          className="max-w-80 min-w-0 rounded-sm text-primary-text underline underline-offset-2 wrap-anywhere focus-visible:outline-2 focus-visible:outline-ring"
        >
          {text}
        </a>
        {canEdit && (
          <button
            type="button"
            data-edit={column.id}
            // F2 does this from the keyboard.
            tabIndex={-1}
            aria-label={`Edit ${column.name} of ${rowName}`}
            title="Edit (F2)"
            className="ml-auto grid size-6.5 shrink-0 place-items-center rounded-md text-muted-foreground transition-opacity group-hover/row:opacity-100 hover:text-foreground [@media(hover:hover)]:opacity-0"
          >
            <PencilIcon aria-hidden className="size-3.5" />
          </button>
        )}
      </span>
    );
  }
  let content: ReactNode = <span className={cn("max-w-96 min-w-0 wrap-anywhere", column.type === "number" && "ml-auto tabular-nums")}>{text}</span>;
  if (column.type === "select" && text) content = <span className="max-w-60 truncate rounded-full bg-foreground/[0.07] px-2 py-0.5 text-[12px] font-medium">{text}</span>;
  if (!canEdit) return <span className={CELL}>{content}</span>;
  return (
    <button
      type="button"
      data-cell={column.id}
      data-edit={column.id}
      aria-label={label}
      aria-haspopup={hasMenu(column.type) ? "menu" : undefined}
      aria-expanded={hasMenu(column.type) ? open : undefined}
      className={cn(CELL, "h-full hover:bg-foreground/8 aria-expanded:bg-foreground/8")}
    >
      {content}
    </button>
  );
}

/** A field that takes the cell's place. Enter or leaving it saves, and Escape does not. */
function TextCell({ label, column, value, onDone }: { label: string; column: TableColumn; value: CellValue | undefined; onDone: Done }) {
  const over = useRef(false);
  const [initial] = useState(value === undefined ? "" : String(value));
  function finish(input: HTMLInputElement, byKey: boolean): void {
    if (over.current) return;
    // Left as it was, so a colleague's newer value stands.
    if (!input.validity.badInput && input.value === initial) {
      over.current = true;
      return onDone(undefined, byKey);
    }
    // A half-typed date reads as empty, and must not clear the old one.
    const read = input.validity.badInput ? { error: "Enter a full date." } : readCell(column, input.value);
    if (read.error !== undefined && byKey) {
      input.setCustomValidity(read.error);
      input.reportValidity();
      return;
    }
    over.current = true;
    if (read.error !== undefined) onDone(undefined, false, `${read.error}${input.value ? ` “${shorten(input.value)}” was not saved.` : ""}`);
    else onDone(read.value, byKey);
  }
  return (
    <Input
      autoFocus
      aria-label={label}
      defaultValue={initial}
      type={column.type === "date" ? "date" : "text"}
      inputMode={column.type === "number" ? "decimal" : column.type === "link" ? "url" : undefined}
      min={column.type === "date" ? MIN_DATE : undefined}
      max={column.type === "date" ? MAX_DATE : undefined}
      maxLength={column.type === "date" ? undefined : MAX_CELL}
      onFocus={(event) => column.type !== "date" && event.target.select()}
      onInput={(event) => event.currentTarget.setCustomValidity("")}
      onBlur={(event) => finish(event.target, false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          over.current = true;
          onDone(undefined, true);
        } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          finish(event.currentTarget, true);
        }
      }}
      className="m-0.5 h-8.5 w-[calc(100%-0.25rem)] bg-background"
    />
  );
}
