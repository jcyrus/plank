"use client";

import { createContext, type MouseEvent, useContext } from "react";
import type { BoardColumn, Label, Person } from "@/services/boards";

/** What drafts need to know about the board they are for. */
export interface DraftBoard {
  slug: string;
  boardId: string;
  boardKey: string;
  columns: BoardColumn[];
  labels: Label[];
  people: Person[];
  /** Opens a task beside the board. Without this, a link goes there. */
  openTask?: (number: number, event: MouseEvent) => void;
}

export const DraftBoardContext = createContext<DraftBoard | null>(null);

export function useDraftBoard(): DraftBoard {
  const value = useContext(DraftBoardContext);
  if (!value) throw new Error("useDraftBoard needs a DraftBoardContext");
  return value;
}
