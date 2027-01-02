import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { loadBoardMemory } from "@/services/board-memory";
import { boardRole } from "@/services/access";
import { chatAllowed, chatReadsContent, myAllowance, resetText } from "@/services/ai-usage";
import { findBoard, listColumns, listLabels, listPeople } from "@/services/boards";
import { listChats, loadSavedChat } from "@/services/chats";
import { aiService } from "./ai";
import type { ChatOffer } from "./drafts";
import { loadWorkspace } from "./workspace-page";

/** What the chat needs, or null for guests and where it is off. */
export async function loadChatOffer(ctx: WorkspaceContext): Promise<ChatOffer | null> {
  const service = aiService();
  if (ctx.role === "guest" || !service || !(await chatAllowed(ctx))) return null;
  const { ready, percent, instanceFull } = await myAllowance(ctx.db);
  return ready ? { service, percent, instanceFull, resets: resetText(), reads: await chatReadsContent(ctx) } : null;
}

/** Whether the board has a Chat page for this person. One who has chats can still read and delete them once chat is off. */
export async function showsChat(ctx: WorkspaceContext, boardId: string, offer: ChatOffer | null): Promise<boolean> {
  return offer !== null || (ctx.role !== "guest" && (await listChats(ctx, boardId)).length > 0);
}

/** A board's Chat page without its tasks, or the not-found page. Loaded once per request. */
export const loadChatPage = cache(async (slug: string, key: string, chatId: string | null) => {
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    const role = board && (await boardRole(ctx, board.id));
    if (!board || !role || ctx.role === "guest") return null;
    const offer = await loadChatOffer(ctx);
    const chats = await listChats(ctx, board.id);
    if (!offer && !chats.length) return "off" as const;
    return {
      board,
      offer,
      chats,
      memory: role !== "viewer" ? await loadBoardMemory(ctx,board.id) : undefined,
      chat: chatId ? await loadSavedChat(ctx, board.id, chatId) : null,
      columns: await listColumns(ctx, board.id),
      labels: await listLabels(ctx),
      people: await listPeople(ctx, board.id),
      canEdit: role !== "viewer",
      isWorkspaceAdmin: ctx.role === "admin",
    };
  });
  if (!data) notFound();
  // Also where someone ends up who deletes their last chat after chat was turned off.
  if (data === "off") redirect(`/w/${encodeURIComponent(slug)}/b/${key}`);
  return data;
});
