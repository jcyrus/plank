"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { mayLeave } from "@/lib/leave";
import { returnFocus } from "@/lib/return-focus";
import { cn } from "@/lib/utils";
import { useBoard } from "./board-context";
import { ErrorBanner } from "./task-bits";
import { type LoadedTask, TaskPanel } from "./task-panel";
import { UndoBar } from "./undo-bar";

interface Props {
  /** The task in the address, once the server has sent it. */
  detail: LoadedTask | null;
  /** The address names a task that is not on this board. */
  missing: boolean;
}

/** Slides the open task in. It starts from what its card shows and fills in the rest on arrival. */
export function TaskSheet({ detail, missing }: Props) {
  const { cards, heading, closeTask, full, setFull, copyLink } = useBoard();
  const pathname = usePathname();
  const params = useSearchParams();
  const panel = useRef<HTMLDivElement>(null);

  const openId = heading ? heading.taskId : (detail?.task.id ?? null);
  // These outlive closing, so the panel keeps its content while it slides away.
  const [shownId, setShownId] = useState(openId);
  if (openId && openId !== shownId) setShownId(openId);
  const [shownFull, setShownFull] = useState(full);
  if (openId && full !== shownFull) setShownFull(full);
  const [kept, setKept] = useState(detail);
  if (detail && detail !== kept) setKept(detail);

  const loaded = [detail, kept].find((one) => one?.task.id === shownId) ?? null;
  const card = cards.find(({ id }) => id === shownId);
  // A kept copy can be older than the card.
  const task = loaded && (loaded === detail || !card) ? loaded.task : card && { ...card, archived: false };

  const open = Boolean(openId && task);
  return (
    <>
      {/* An open panel covers the page, so the bar moves into it. */}
      {!open && (
        <UndoBar className="fixed inset-x-4 bottom-4 md:left-[14.75rem] md:group-data-[sidebar-collapsed]/shell:left-0 md:group-has-data-bulk-bar/board:bottom-18" />
      )}
      {missing && !openId && params.has("task") && (
        <ErrorBanner
          message="That task does not exist, or it has been deleted."
          onDismiss={() => {
            const next = new URLSearchParams(params);
            next.delete("task");
            next.delete("full");
            const query = next.toString();
            window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
          }}
        />
      )}
      <Sheet open={open} onOpenChange={(open) => !open && mayLeave() && closeTask()}>
        <SheetContent
          ref={panel}
          // Not the title field: focusing that looks as if editing has begun.
          initialFocus={panel}
          // The card may have moved to another column, where it is a new element.
          finalFocus={() => returnFocus(document.querySelector<HTMLElement>(`[data-task="${CSS.escape(shownId ?? "")}"]`))}
          // Only classes differ in full view, so switching keeps whatever is being typed.
          data-full={shownFull || undefined}
          onKeyDown={(event) => {
            if (!task || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
            const target = event.target as HTMLElement;
            if (target.closest("input, textarea, select, [contenteditable], [role=menu], [role=listbox], [role=alertdialog]")) return;
            const key = event.key.toLowerCase();
            if (key !== "f" && key !== "l") return;
            event.preventDefault();
            if (key === "f") setFull(!full);
            else copyLink(task);
          }}
          className={cn(
            "group/task plank-scroll gap-0 overflow-y-auto data-[side=right]:w-full",
            shownFull ? "data-[side=right]:sm:max-w-[calc(100vw-1rem)]" : "data-[side=right]:sm:max-w-[38rem]",
          )}
        >
          {task && <TaskPanel key={task.id} task={task} loaded={loaded} />}
          {open && <UndoBar className="sticky bottom-4 mt-auto px-4" />}
        </SheetContent>
      </Sheet>
    </>
  );
}
