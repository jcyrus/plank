import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { boardRole } from "@/services/access";
import { findBoard } from "@/services/boards";
import { loadTable } from "@/services/page-tables";
import { listPages, loadPage } from "@/services/pages";
import { loadChatOffer, showsChat } from "./chat-page";
import { loadWorkspace } from "./workspace-page";

/** A board's knowledgebase without its tasks, or the not-found page. Loaded once per request. */
export const loadDocs = cache(async (slug: string, key: string) => {
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    const role = board && (await boardRole(ctx, board.id));
    if (!board || !role) return null;
    const guest = ctx.role === "guest";
    return { board, pages: await listPages(ctx, board.id), hasChat: await showsChat(ctx, board.id, await loadChatOffer(ctx)), guest, canEdit: !guest && role !== "viewer", isAdmin: !guest && role === "admin" };
  });
  if (!data) notFound();
  return data;
});

export const loadDoc = cache(async (slug: string, key: string, id: string) => {
  const page = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    const found = board && (await loadPage(ctx, board.id, id));
    return found && { ...found, table: found.kind === "table" ? await loadTable(ctx, board.id, found.id) : null };
  });
  if (!page) notFound();
  return page;
});
