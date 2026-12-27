"use client";

import { createContext, type MouseEvent, useContext } from "react";
import type { UndoNotice } from "@/hooks/use-undo";
import type { ChangedTask, TaskChange } from "@/lib/task-change";
import type { BoardColumn, Label, Person, TaskCard } from "@/services/boards";

/** A card on screen. One that is still being saved has no number yet and cannot be opened or moved. */
export type ShownCard = TaskCard & { pending?: boolean };

export interface BoardContextValue {
  slug: string;
  boardId: string;
  boardKey: string;
  userId: string;
  canEdit: boolean;
  isAdmin: boolean;
  people: Person[];
  labels: Label[];
  columns: BoardColumn[];
  cards: ShownCard[];
  doneColumnId?: string;
  /** Where the panel is going while the address catches up: to a task, or closed. */
  heading: { taskId: string | null; full: boolean } | null;
  /** Whether the open task fills the window. */
  full: boolean;
  setFull: (full: boolean) => void;
  /** Opens the task panel, or a new tab when the click asks for one. */
  openTask: (card: TaskCard, event?: MouseEvent, full?: boolean) => void;
  closeTask: () => void;
  /** Copies the task's title and link, to paste into a chat. */
  copyLink: (task: Pick<TaskCard, "number" | "title">) => void;
  /** Makes a change undoable. Call it as the change is sent, and what it returns if saving fails. */
  remember: (task: ChangedTask, change: TaskChange) => () => void;
  undo: { notice: UndoNotice | null; error?: string; run: () => void; hide: () => void };
}

export const BoardContext = createContext<BoardContextValue | null>(null);

export function useBoard(): BoardContextValue {
  const value = useContext(BoardContext);
  if (!value) throw new Error("useBoard needs a BoardContext");
  return value;
}
