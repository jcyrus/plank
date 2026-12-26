"use client";

import { createContext, type MouseEvent, useContext } from "react";
import type { Label, Person } from "@/services/boards";

export interface BoardContextValue {
  slug: string;
  boardId: string;
  boardKey: string;
  canEdit: boolean;
  isAdmin: boolean;
  people: Person[];
  labels: Label[];
  doneColumnId?: string;
  /** Opens the task panel, or a new tab when the click asks for one. */
  openTask: (number: number, event?: MouseEvent) => void;
}

export const BoardContext = createContext<BoardContextValue | null>(null);

export function useBoard(): BoardContextValue {
  const value = useContext(BoardContext);
  if (!value) throw new Error("useBoard needs a BoardContext");
  return value;
}
