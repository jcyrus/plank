import "server-only";
import { notFound } from "next/navigation";
import { boardRole } from "@/services/access";
import { chatAllowed, myAllowance, resetText } from "@/services/ai-usage";
import { cache } from "react";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { findBoard, listCards, listColumns, listLabels, listPeople } from "@/services/boards";
import { loadBoardMemory } from "@/services/board-memory";
import { listSavedFilters } from "@/services/saved-filters";
import { aiService } from "./ai";
import { loadWorkspace } from "./workspace-page";

/** What the chat needs, or null where it is off. */
async function loadChat(ctx: WorkspaceContext) {
  const service = aiService();
  if (!service || !(await chatAllowed(ctx))) return null;
  const { ready, percent, instanceFull } = await myAllowance(ctx.db);
  return ready ? { service, percent, instanceFull, resets: resetText() } : null;
}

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
        boardMemory: await loadBoardMemory(ctx, board.id),
        canEdit: role !== "viewer",
        chat: ctx.role === "guest" || role === "viewer" ? null : await loadChat(ctx),
        isAdmin: role === "admin",
      }
    );
  });
  if (!data) notFound();
  return data;
});
