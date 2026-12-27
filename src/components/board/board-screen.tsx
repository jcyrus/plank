"use client";

import { ArchiveIcon, KeyboardIcon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import {
  assignAction,
  createTaskAction,
  editTaskAction,
  moveColumnAction,
  moveTaskAction,
  setLabelsAction,
} from "@/app/w/[slug]/b/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsClient } from "@/hooks/use-is-client";
import { useMutation } from "@/hooks/use-mutation";
import { matches, readFilters, writeFilters } from "@/lib/filters";
import { moveItem } from "@/lib/move-item";
import { readSort, writeSort } from "@/lib/sort";
import { cn } from "@/lib/utils";
import type { BoardColumn, BoardSummary, Label, Person, TaskCard } from "@/services/boards";
import { BoardContext, type BoardContextValue, type ShownCard } from "./board-context";
import { FilterBar } from "./filter-bar";
import { type Drop, Kanban } from "./kanban";
import { type CardChange, ListView } from "./list-view";
import { ErrorBanner } from "./task-bits";

interface Props {
  slug: string;
  board: BoardSummary;
  columns: BoardColumn[];
  cards: TaskCard[];
  labels: Label[];
  people: Person[];
  userId: string;
  canEdit: boolean;
  isAdmin: boolean;
  /** The open task's panel, which belongs to the page. */
  children: ReactNode;
}

type Move = { columnId: string; drop: Drop };
type Edit = { id: string; values: Partial<TaskCard> };

const SHORTCUTS = [
  ["Ctrl K or ⌘K", "Search tasks and boards"],
  ["C", "New task"],
  ["Arrow keys", "Go between tasks"],
  ["Enter", "Open the task, or edit the chosen cell in the list"],
  ["F2", "Rename the task, in the list"],
  ["[ and ]", "Move the task to the previous or next column"],
  ["Space", "Pick up the task, then use arrow keys and Space to drop it"],
  ["Esc", "Close the task"],
  ["?", "Show this list"],
] as const;

let added = 0;

const taskButton = (id: string) => document.querySelector<HTMLElement>(`[data-task="${CSS.escape(id)}"]`);

export function BoardScreen({ slug, board, columns, cards, labels, people, userId, canEdit, isAdmin, children }: Props) {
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

  const [shownCards, changeCardsNow] = useOptimistic<ShownCard[], ShownCard | Move | Edit>(cards, (current, change) => {
    if ("values" in change) return current.map((card) => (card.id === change.id ? { ...card, ...change.values } : card));
    if (!("drop" in change)) return [...current, change];
    const moved = current.find(({ id }) => id === change.drop.id);
    return moved ? moveItem(current, { ...moved, columnId: change.columnId }, change.drop) : current;
  });
  const [shownColumns, moveColumnNow] = useOptimistic(columns, (current, drop: Drop) => {
    const moved = current.find(({ id }) => id === drop.id);
    return moved ? moveItem(current, moved, drop) : current;
  });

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
  function moveTask(columnId: string, drop: Drop) {
    const { id: taskId, aboveId, belowId } = drop;
    mutate(() => moveTaskAction(slug, { taskId, columnId, aboveId, belowId }), {
      optimistic: () => changeCardsNow({ columnId, drop }),
    });
  }
  /** Saves one change made in the list. */
  function editCard(card: TaskCard, change: CardChange) {
    const { id: taskId } = card;
    if ("columnId" in change) return moveTask(change.columnId, { id: taskId, aboveId: null, belowId: null });
    let values: Edit["values"];
    let action;
    if ("userId" in change) {
      const { userId, assigned } = change;
      const others = card.assigneeIds.filter((id) => id !== userId);
      values = { assigneeIds: assigned ? [...others, userId] : others };
      action = () => assignAction(slug, { taskId, userId, assigned });
    } else if ("labelIds" in change) {
      values = change;
      action = () => setLabelsAction(slug, { taskId, ...change });
    } else {
      values = change;
      action = () => editTaskAction(slug, { taskId, ...change });
    }
    mutate(action, {
      optimistic: () => changeCardsNow({ id: taskId, values }),
      explain: (message) => `${board.key}-${card.number} was not changed. ${message}`,
    });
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
  function moveColumn(drop: Drop) {
    const { id: columnId, aboveId, belowId } = drop;
    mutate(() => moveColumnAction(slug, { columnId, aboveId, belowId }), { optimistic: () => moveColumnNow(drop) });
  }

  const context = useMemo<BoardContextValue>(
    () => ({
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

  // A task moved by [ or ] is a new element in its new column, so focus has to follow it.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (!refocus.current) return;
    const button = taskButton(refocus.current);
    if (button && document.activeElement !== button) button.focus();
    refocus.current = null;
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      // An open panel or dialog has the keyboard. One that is sliding away does not.
      if (document.querySelector("[role=dialog][data-open], [role=alertdialog][data-open]")) return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog], [role=alertdialog]")) return;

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
        data-saving={pending || undefined}
        className={cn("flex flex-col gap-4", view === "board" && "h-[calc(100dvh-5rem)] md:h-[calc(100dvh-3rem)]")}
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
            onEdit={editCard}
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
