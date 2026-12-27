import "server-only";
import { notFound } from "next/navigation";
import { boardRole } from "@/services/access";
import { cache } from "react";
import { findBoard, listCards, listColumns, listLabels, listPeople } from "@/services/boards";
import { listSavedFilters } from "@/services/saved-filters";
import { loadWorkspace } from "./workspace-page";

/** A board and everything on it, or the not-found page. Loaded once per request. */
export const loadBoard = cache(async (slug: string, key: string) => {
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    const role = board && (await boardRole(ctx, board.id));
    return (
      board &&
      role && {
        board,
        columns: await listColumns(ctx, board.id),
        cards: await listCards(ctx, board.id),
        labels: await listLabels(ctx),
        people: await listPeople(ctx, board.id),
        savedFilters: await listSavedFilters(ctx, board.id),
        canEdit: role !== "viewer",
        isAdmin: role === "admin",
      }
    );
  });
  if (!data) notFound();
  return data;
});
