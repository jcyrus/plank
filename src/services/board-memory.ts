import { and, eq, sql } from "drizzle-orm";
import { hasNote, insertNote, memorySections } from "@/lib/memory-sections";
import { z } from "zod";
import { boardMemories } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { type BoardMemoryData, MAX_BOARD_MEMORY, MAX_MEMORY_ENTRY } from "@/lib/drafts";
import { requireEditor } from "./access";
import { UserError } from "./errors";
import { takeTurns } from "./ordering";

export const saveBoardMemoryInput = z.object({
  boardId: z.uuid(),
  content: z.string().max(MAX_BOARD_MEMORY, `Use ${MAX_BOARD_MEMORY.toLocaleString("en-GB")} characters or fewer.`),
  expectedVersion: z.int().nonnegative(),
});

export const appendBoardMemoryInput = z.object({
  boardId: z.uuid(),
  destination: z.object({ index: z.int().nonnegative(), version: z.int().nonnegative() }).optional(),
  entry: z
    .string()
    .trim()
    .min(1, "Enter a memory note.")
    .max(MAX_MEMORY_ENTRY, `Use ${MAX_MEMORY_ENTRY.toLocaleString("en-GB")} characters or fewer.`),
});

/** Formats and appends a discrete note to an existing board memory Markdown document. */
export function appendMemoryEntry(current: string, entry: string): string {
  const cleanCurrent = current.replace(/\r\n/g, "\n").trim();
  const cleanEntry = entry.replace(/\r\n/g, "\n").trim();
  if (!cleanEntry) return cleanCurrent;
  const formatted = /^([-*]\s|#)/.test(cleanEntry) ? cleanEntry : `- ${cleanEntry}`;
  if (!cleanCurrent) return formatted;
  const lastLine = cleanCurrent
    .split("\n")
    .map((line) => line.trim())
    .findLast(Boolean);
  const separator = lastLine && /^[-*]\s/.test(lastLine) ? "\n" : "\n\n";
  return `${cleanCurrent}${separator}${formatted}`;
}

export async function loadBoardMemory({ db, workspace }: WorkspaceContext, boardId: string): Promise<BoardMemoryData> {
  const [row] = await db
    .select({ content: boardMemories.content, version: boardMemories.version })
    .from(boardMemories)
    .where(and(eq(boardMemories.workspaceId, workspace.id), eq(boardMemories.boardId, boardId)));
  return row ?? { content: "", version: 0 };
}

export async function saveBoardMemory(
  ctx: WorkspaceContext,
  input: z.infer<typeof saveBoardMemoryInput>,
): Promise<{ conflict: boolean; memory: BoardMemoryData }> {
  if (ctx.role === "guest") throw new UserError("Board memory is unavailable.");
  await requireEditor(ctx, sql`app.board_role(${input.boardId})`, "That board no longer exists.");
  await takeTurns(ctx.db, input.boardId);
  const content = input.content.replace(/\r\n/g, "\n").trim();
  const [existing] = await ctx.db
    .select({ content: boardMemories.content, version: boardMemories.version })
    .from(boardMemories)
    .where(and(eq(boardMemories.workspaceId, ctx.workspace.id), eq(boardMemories.boardId, input.boardId)));
  if (!existing) {
    if (input.expectedVersion !== 0) return { conflict: true, memory: { content: "", version: 0 } };
    await ctx.db.insert(boardMemories).values({
      workspaceId: ctx.workspace.id,
      boardId: input.boardId,
      content,
      version: 1,
      updatedAt: new Date(),
      updatedBy: ctx.userId,
    });
    return { conflict: false, memory: { content, version: 1 } };
  }
  if (existing.version !== input.expectedVersion) {
    return { conflict: true, memory: existing };
  }
  const version = existing.version + 1;
  await ctx.db
    .update(boardMemories)
    .set({ content, version, updatedAt: new Date(), updatedBy: ctx.userId })
    .where(and(eq(boardMemories.workspaceId, ctx.workspace.id), eq(boardMemories.boardId, input.boardId)));
  return { conflict: false, memory: { content, version } };
}

export async function appendBoardMemory(
  ctx: WorkspaceContext,
  input: z.infer<typeof appendBoardMemoryInput>,
): Promise<BoardMemoryData> {
  if (ctx.role === "guest") throw new UserError("Board memory is unavailable.");
  await requireEditor(ctx, sql`app.board_role(${input.boardId})`, "That board no longer exists.");
  await takeTurns(ctx.db, input.boardId);
  const [existing] = await ctx.db
    .select({ content: boardMemories.content, version: boardMemories.version })
    .from(boardMemories)
    .where(and(eq(boardMemories.workspaceId, ctx.workspace.id), eq(boardMemories.boardId, input.boardId)));
  const current = existing?.content ?? "";
  if (hasNote(current, input.entry)) throw new UserError("That note is already in memory.");
  const sections = memorySections(current);
  const dest = input.destination;
  if (dest && (dest.version !== existing?.version || !sections[dest.index]))
    throw new UserError("Memory changed. Refresh and choose a section again.");
  const next = dest ? insertNote(current, input.entry, dest.index) : appendMemoryEntry(current, input.entry);
  if (next.length > MAX_BOARD_MEMORY) {
    throw new UserError("Board memory is full. Edit or shorten it before adding more.");
  }
  if (!existing) {
    await ctx.db.insert(boardMemories).values({
      workspaceId: ctx.workspace.id,
      boardId: input.boardId,
      content: next,
      version: 1,
      updatedAt: new Date(),
      updatedBy: ctx.userId,
    });
    return { content: next, version: 1 };
  }
  const version = existing.version + 1;
  await ctx.db
    .update(boardMemories)
    .set({ content: next, version, updatedAt: new Date(), updatedBy: ctx.userId })
    .where(and(eq(boardMemories.workspaceId, ctx.workspace.id), eq(boardMemories.boardId, input.boardId)));
  return { content: next, version };
}
