"use client";

import { ArchiveIcon, KeyboardIcon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { createTaskAction, deleteFilterAction, editTasksAction, moveColumnAction, saveFilterAction } from "@/app/w/[slug]/b/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsClient } from "@/hooks/use-is-client";
import { useMutation } from "@/hooks/use-mutation";
import { useUndo } from "@/hooks/use-undo";
import { changeSaved, type Filters, findSaved, matches, readFilters, type SavedFilter, writeFilters } from "@/lib/filters";
import { moveItem } from "@/lib/move-item";
import { readSort, writeSort } from "@/lib/sort";
import {
  applyChange,
  applyEdits,
  type BulkChange,
  type ChangedTask,
  describeChange,
  needsChange,
  reverseChange,
  reverseEdits,
  type TaskChange,
  type TaskEdit,
} from "@/lib/task-change";
import { cn } from "@/lib/utils";
import type { BoardColumn, BoardSummary, Label, Person, TaskCard } from "@/services/boards";
import { BoardContext, type BoardContextValue, type ShownCard } from "./board-context";
import { FilterBar } from "./filter-bar";
import { type Drop, Kanban } from "./kanban";
import { ListView } from "./list-view";
import { SavedFilters } from "./saved-filters";
import { sendChange } from "./send-change";
import { ErrorBanner, PRIORITY_NAMES } from "./task-bits";

interface Props {
  slug: string;
  board: BoardSummary;
  columns: BoardColumn[];
  cards: TaskCard[];
  labels: Label[];
  people: Person[];
  savedFilters: SavedFilter[];
  userId: string;
  canEdit: boolean;
  isAdmin: boolean;
  /** The open task's panel, which belongs to the page. */
  children: ReactNode;
}

type Edit = { card: TaskCard; change: TaskChange };
type BulkEdit = { cards: ShownCard[]; edits: TaskEdit[] };

const SHORTCUTS = [
  ["Ctrl K or ⌘K", "Search tasks and boards"],
  ["C", "New task"],
  ["Arrow keys", "Go between tasks"],
  ["Enter", "Open the task, or edit the chosen cell in the list"],
  ["F2", "Rename the task, in the list"],
  ["X", "Select the task, in the list. Shift X selects every task from the last one to this"],
  ["E", "Go to the actions for the selected tasks"],
  ["[ and ]", "Move the task to the previous or next column"],
  ["Space", "Pick up the task, then use arrow keys and Space to drop it"],
  ["Ctrl Z or ⌘Z", "Undo your last change to a task"],
  ["Esc", "Close the task"],
  ["?", "Show this list"],
] as const;

let added = 0;

const taskButton = (id: string) => document.querySelector<HTMLElement>(`[data-task="${CSS.escape(id)}"]`);

export function BoardScreen({ slug, board, columns, cards, labels, people, savedFilters, userId, canEdit, isAdmin, children }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const isClient = useIsClient();
  const [composingIn, setComposingIn] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [, startOpening] = useTransition();
  // Reverts by itself once the address, and with it the panel's content, has arrived.
  const [heading, setHeading] = useOptimistic<BoardContextValue["heading"]>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const { mutate, pending, error, dismiss } = useMutation();

  const [shownCards, changeCardsNow] = useOptimistic<ShownCard[], ShownCard | Edit | BulkEdit>(cards, (current, next) => {
    if ("edits" in next) return applyEdits(current, next.cards, next.edits);
    return "change" in next ? applyChange(current, next.card, next.change) : [...current, next];
  });
  const [shownColumns, moveColumnNow] = useOptimistic(columns, (current, drop: Drop) => {
    const moved = current.find(({ id }) => id === drop.id);
    return moved ? moveItem(current, moved, drop) : current;
  });

  const [shownFilters, changeSavedNow] = useOptimistic(savedFilters, changeSaved);

  const { remember: rememberEntry, undo, ...undoing } = useUndo();
  const names = useMemo(
    () => ({ boardKey: board.key, columns: shownColumns, people, labels, priorities: PRIORITY_NAMES }),
    [board.key, shownColumns, people, labels],
  );
  const remember = useCallback(
    (task: ChangedTask, change: TaskChange) => {
      const back = reverseChange(task, change, shownCards.filter((card) => !card.pending));
      const card = shownCards.find(({ id }) => id === task.id);
      return rememberEntry({
        taskId: task.id,
        text: describeChange(task, change, names),
        run: () => sendChange(slug, task.id, back, change),
        optimistic: () => card && changeCardsNow({ card, change: back }),
      });
    },
    [rememberEntry, changeCardsNow, slug, shownCards, names],
  );

  const view = params.get("view") === "list" ? "list" : "board";
  const filters = readFilters(params);
  const doneColumnId = shownColumns.length > 1 ? shownColumns.at(-1)?.id : undefined;
  // Due filters depend on the viewer's date, which the server does not know.
  const usable = isClient ? filters : { ...filters, due: null };
  const now = new Date();
  const visible = shownCards.filter((card) => matches(card, usable, doneColumnId, now));
  const totals = new Map(shownColumns.map(({ id }) => [id, shownCards.filter((c) => c.columnId === id).length]));

  /** Changes the address without a server round trip; the tasks are already here. */
  function setParams(next: URLSearchParams) {
    const query = next.toString();
    window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
  }
  function setView(next: "board" | "list") {
    const query = new URLSearchParams(params);
    if (next === "list") query.set("view", "list");
    else query.delete("view");
    setParams(query);
  }

  function compose(columnId: string | null) {
    if (columnId !== composingIn) setNewTitle("");
    setComposingIn(columnId);
  }
  function changeCard(card: TaskCard, change: TaskChange) {
    mutate(() => sendChange(slug, card.id, change), {
      optimistic: () => changeCardsNow({ card, change }),
      explain: (message) => `${board.key}-${card.number} was not changed. ${message}`,
      onError: remember(card, change),
    });
  }
  /** Changes several tasks as one step, which one undo takes back. */
  function changeCards(chosen: ShownCard[], change: BulkChange) {
    const changed = chosen.filter((card) => needsChange(card, change));
    if (!changed.length) return;
    if (changed.length === 1) return changeCard(changed[0]!, change);
    const edits = [{ taskIds: changed.map(({ id }) => id), change }];
    const back = reverseEdits(changed, change, shownCards.filter((card) => !card.pending));
    mutate(() => editTasksAction(slug, { boardId: board.id, edits }), {
      optimistic: () => changeCardsNow({ cards: changed, edits }),
      explain: (message) => `${changed.length} tasks were not changed. ${message}`,
      onError: rememberEntry({
        text: describeChange(changed, change, names),
        run: () => editTasksAction(slug, { boardId: board.id, edits: back }),
        optimistic: () => changeCardsNow({ cards: changed, edits: back }),
      }),
    });
  }
  function moveTask(columnId: string, { id, aboveId, belowId }: Drop) {
    const card = shownCards.find((one) => one.id === id);
    if (card) changeCard(card, { columnId, aboveId, belowId });
  }
  /** Shows the task at once. If it cannot be saved, its title comes back to be tried again. */
  function createTask(columnId: string, title: string) {
    const card: ShownCard = {
      id: `pending-${(added += 1)}`,
      number: 0,
      title,
      columnId,
      priority: "none",
      assigneeIds: [],
      dueDate: null,
      labelIds: [],
      comments: 0,
      pending: true,
    };
    setNewTitle("");
    mutate(() => createTaskAction(slug, { columnId, title }), {
      optimistic: () => changeCardsNow(card),
      explain: (message) => `"${title}" was not added. ${message}`,
      onError: () => {
        setComposingIn((current) => current ?? columnId);
        setNewTitle((current) => current || title);
      },
    });
  }
  const filterButton = useRef<HTMLButtonElement>(null);
  /** Saves these filters under the name, or deletes what has that name if there are none. */
  function changeFilter(name: string, next: Filters | null) {
    const old = findSaved(shownFilters, name);
    const send = (name: string, filters: Filters | null) =>
      filters ? saveFilterAction(slug, { boardId: board.id, name, filters }) : deleteFilterAction(slug, { boardId: board.id, name });
    const back = old ?? { name, filters: null };
    mutate(() => send(name, next), {
      optimistic: () => changeSavedNow({ name, filters: next }),
      explain: (message) => `The filter ${name} was not ${next ? "saved" : "deleted"}. ${message}`,
      onError: rememberEntry({
        text: `Filter ${name} ${next ? (old ? "replaced" : "saved") : "deleted"}`,
        run: () => send(back.name, back.filters),
        optimistic: () => changeSavedNow(back),
      }),
    });
    // What was pressed goes away.
    filterButton.current?.focus();
  }
  function moveColumn(drop: Drop) {
    const send = ({ id: columnId, aboveId, belowId }: Drop) => moveColumnAction(slug, { columnId, aboveId, belowId });
    const index = shownColumns.findIndex(({ id }) => id === drop.id);
    const back = { id: drop.id, aboveId: shownColumns[index - 1]?.id ?? null, belowId: shownColumns[index + 1]?.id ?? null };
    mutate(() => send(drop), {
      optimistic: () => moveColumnNow(drop),
      onError: rememberEntry({
        text: `${shownColumns[index]?.name} column moved`,
        run: () => send(back),
        optimistic: () => moveColumnNow(back),
      }),
    });
  }

  // A task moved by a key or an undo can be a new element in its new place, so focus has to follow it.
  const refocus = useRef<string | null>(null);
  function undoLast() {
    const entry = undo();
    const panel = document.querySelector<HTMLElement>("[role=dialog][data-open]");
    // The button that was pressed goes away.
    if (panel) panel.focus();
    else if (entry?.taskId) refocus.current = entry.taskId;
  }

  const base = useMemo<Omit<BoardContextValue, "undo">>(
    () => ({
      remember,
      slug,
      boardId: board.id,
      boardKey: board.key,
      userId,
      canEdit,
      isAdmin,
      people,
      labels,
      columns: shownColumns,
      cards: shownCards,
      doneColumnId,
      heading,
      openTask(card, event) {
        const query = new URLSearchParams(params);
        query.set("task", `${board.key}-${card.number}`);
        const href = `${pathname}?${query}`;
        if (event?.metaKey || event?.ctrlKey) {
          window.open(href, "_blank", "noopener");
          return;
        }
        startOpening(() => {
          setHeading({ taskId: card.id });
          router.push(href, { scroll: false });
        });
      },
      closeTask() {
        const query = new URLSearchParams(window.location.search);
        query.delete("task");
        const rest = query.toString();
        startOpening(() => {
          setHeading({ taskId: null });
          router.push(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
        });
      },
    }),
    [
      remember,
      slug,
      board.id,
      board.key,
      userId,
      canEdit,
      isAdmin,
      people,
      labels,
      shownColumns,
      shownCards,
      doneColumnId,
      heading,
      setHeading,
      params,
      pathname,
      router,
    ],
  );

  const context: BoardContextValue = {
    ...base,
    undo: { notice: undoing.notice, error: undoing.error, hide: undoing.hide, run: undoLast },
  };

  useEffect(() => {
    if (!refocus.current) return;
    const button = taskButton(refocus.current);
    if (button && document.activeElement !== button) button.focus();
    refocus.current = null;
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z") {
        const target = event.target as HTMLElement;
        // Text fields have their own undo, and a task in mid-drag is not anywhere yet.
        if (event.defaultPrevented || target.closest("input:not([type=checkbox]), textarea, [contenteditable=true], [aria-pressed=true]")) return;
        if (document.querySelector("[role=alertdialog][data-open]")) return;
        event.preventDefault();
        undoLast();
        return;
      }
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      // An open panel or dialog has the keyboard. One that is sliding away does not.
      if (document.querySelector("[role=dialog][data-open], [role=alertdialog][data-open]")) return;
      const target = event.target as HTMLElement;
      if (target.closest("input:not([type=checkbox]), textarea, select, [contenteditable], [role=menu], [role=dialog], [role=alertdialog]")) return;

      if (event.key === "?") {
        event.preventDefault();
        setShowShortcuts(true);
        return;
      }
      if (event.key.toLowerCase() === "c" && canEdit && shownColumns[0]) {
        event.preventDefault();
        compose(shownColumns[0].id);
        return;
      }
      const card = visible.find(({ id }) => id === target.dataset.task);
      // While a task is picked up, its keys belong to the drag.
      if (!card || target.getAttribute("aria-pressed") === "true") return;
      const columnIndex = shownColumns.findIndex(({ id }) => id === card.columnId);
      const inColumn = (index: number) => visible.filter(({ columnId }) => columnId === shownColumns[index]?.id);
      const siblings = inColumn(columnIndex);
      const row = siblings.indexOf(card);

      if ((event.key === "[" || event.key === "]") && canEdit) {
        const destination = shownColumns[columnIndex + (event.key === "[" ? -1 : 1)];
        if (!destination) return;
        event.preventDefault();
        refocus.current = card.id;
        moveTask(destination.id, { id: card.id, aboveId: null, belowId: null });
        return;
      }
      let next: TaskCard | undefined;
      // The list handles its own arrow keys.
      if (view === "list") return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        next = siblings[row + (event.key === "ArrowDown" ? 1 : -1)];
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const step = event.key === "ArrowRight" ? 1 : -1;
        for (let index = columnIndex + step; shownColumns[index] && !next; index += step) {
          const other = inColumn(index);
          next = other[Math.min(row, other.length - 1)];
        }
      }
      if (next) {
        event.preventDefault();
        taskButton(next.id)?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  return (
    <BoardContext value={context}>
      <div
        data-saving={pending || undoing.pending || undefined}
        className={cn("group/board flex flex-col gap-4", view === "board" && "h-[calc(100dvh-5rem)] md:h-[calc(100dvh-3rem)]")}
      >
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto truncate">{board.name}</h1>
          <div role="group" aria-label="View" className="flex rounded-md border p-0.5">
            {(["board", "list"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className="rounded-sm px-2 py-1 text-xs text-muted-foreground capitalize transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-accent aria-pressed:font-medium aria-pressed:text-foreground"
              >
                {option}
              </button>
            ))}
          </div>
          <FilterBar
            button={filterButton}
            saved={shownFilters}
            onSave={({ name, filters }) => changeFilter(name, filters)}
            filters={filters}
            onChange={(next) => setParams(writeFilters(params, next))}
            people={people}
            labels={labels}
            userId={userId}
          />
          <div className="flex">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="max-md:hidden"
              onClick={() => setShowShortcuts(true)}
            >
              <KeyboardIcon />
            </Button>
            <Link
              href={`/w/${slug}/b/${board.key}/archive`}
              aria-label="Archived tasks"
              title="Archived tasks"
              className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            >
              <ArchiveIcon />
            </Link>
            {isAdmin && (
              <Link
                href={`/w/${slug}/b/${board.key}/settings`}
                aria-label="Board settings"
                title="Board settings"
                className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
              >
                <SettingsIcon />
              </Link>
            )}
          </div>
          {canEdit && (
            <Button size="sm" title="New task (C)" onClick={() => compose(shownColumns[0]?.id ?? null)}>
              <PlusIcon /> New task
            </Button>
          )}
        </header>
        <SavedFilters
          saved={shownFilters}
          filters={filters}
          people={people}
          labels={labels}
          onChange={(next) => setParams(writeFilters(params, next))}
          onDelete={({ name }) => changeFilter(name, null)}
        />
        <ErrorBanner message={error} onDismiss={dismiss} />
        {children}
        {view === "board" ? (
          <Kanban
            columns={shownColumns}
            cards={visible}
            totals={totals}
            composingIn={composingIn}
            onCompose={compose}
            newTitle={newTitle}
            onNewTitle={setNewTitle}
            onCreateTask={createTask}
            onMoveTask={moveTask}
            onMoveColumn={moveColumn}
          />
        ) : (
          <ListView
            columns={shownColumns}
            cards={visible}
            sort={readSort(params)}
            onSort={(sort) => setParams(writeSort(params, sort))}
            onEdit={changeCard}
            onEditMany={changeCards}
            composingIn={composingIn}
            onCompose={compose}
            newTitle={newTitle}
            onNewTitle={setNewTitle}
            onCreateTask={createTask}
          />
        )}
      </div>
      <Sheet open={showShortcuts} onOpenChange={setShowShortcuts}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Keyboard shortcuts</SheetTitle>
          </SheetHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 px-4">
            {SHORTCUTS.map(([keys, action]) => (
              <div key={keys} className="contents">
                <dt className="font-medium">{keys}</dt>
                <dd className="text-muted-foreground">{action}</dd>
              </div>
            ))}
          </dl>
        </SheetContent>
      </Sheet>
    </BoardContext>
  );
}
