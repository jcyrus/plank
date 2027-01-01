import { and, asc, desc, eq, lte, not, sql } from "drizzle-orm";
import { z } from "zod";
import { chatMessages, chats } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import {
  type AddedTask,
  type ChatSummary,
  draftSchema,
  MAX_DRAFTS,
  MAX_MEMORY_ENTRY,
  type MemorySuggestion,
  type SavedChat,
  type SavedDraft,
  type SavedSuggestion,
  type Source,
} from "@/lib/drafts";
import { UserError } from "./errors";

/* Saved chats. The database shows each one only to the person who had it, and deletes it when they leave the workspace. */

const MOST_CHATS = 200;
/** Questions and answers together. */
const MOST_MESSAGES = 400;
/** How many tasks and saved notes a chat goes on listing. */
const MOST_DONE = 100;
/** As many as could matter: the service that answers gets fewer. */
const HISTORY = 60;
const MAX_TEXT = 100_000;
const GONE = "That chat no longer exists. Start a new one.";

export const chatIdInput = z.object({ chatId: z.uuid() });
export const renameChatInput = chatIdInput.extend({
  title: z.string().trim().min(1, "Enter a name for the chat.").max(100, "Use 100 characters or fewer."),
});
export const keepSuggestionsInput = chatIdInput.extend({
  /** Drafts that were edited or brought back. */
  drafts: z
    .array(
      draftSchema.extend({
        similar: z.object({ key: z.string().max(30), title: z.string().max(500), archived: z.boolean() }).nullable(),
        notes: z.array(z.string().max(300)).max(120),
        fromContent: z.boolean().optional(),
      }),
    )
    .max(MAX_DRAFTS),
  memory: z
    .array(z.object({ id: z.string().max(40), entry: z.string().max(MAX_MEMORY_ENTRY), reason: z.string().max(200).optional(), saved: z.boolean().optional() }))
    .max(MOST_DONE),
  /** IDs of drafts and suggestions that were discarded. */
  removed: z.array(z.string().max(40)).max(2 * MOST_DONE),
});

/** Postgres refuses these in text or JSON: a NUL, and half of a character that was cut in two. */
const storable = (text: string): string => text.replaceAll("\0", "").toWellFormed();
const storableJson = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_, one: unknown) => (typeof one === "string" ? storable(one) : one))) as T;

const thisChat = ({ workspace, userId }: WorkspaceContext, chatId: string) =>
  and(eq(chats.workspaceId, workspace.id), eq(chats.userId, userId), eq(chats.id, chatId));
const messagesOf = ({ workspace }: WorkspaceContext, chatId: string) => and(eq(chatMessages.workspaceId, workspace.id), eq(chatMessages.chatId, chatId));
/** Questions have odd numbers, and the answer to each has the next one. */
const roleOf = (seq: number): "user" | "assistant" => (seq % 2 ? "user" : "assistant");

/** A person's own chats about a board, the latest first. */
export function listChats({ db, workspace, userId }: WorkspaceContext, boardId: string): Promise<ChatSummary[]> {
  return db
    .select({ id: chats.id, title: chats.title })
    .from(chats)
    .where(and(eq(chats.workspaceId, workspace.id), eq(chats.userId, userId), eq(chats.boardId, boardId)))
    .orderBy(desc(chats.updatedAt), asc(chats.id));
}

export async function loadSavedChat(ctx: WorkspaceContext, boardId: string, chatId: string): Promise<SavedChat | null> {
  if (!z.uuid().safeParse(chatId).success) return null;
  const [chat] = await ctx.db
    .select({ id: chats.id, title: chats.title, drafts: chats.drafts, memory: chats.memory })
    .from(chats)
    .where(and(thisChat(ctx, chatId), eq(chats.boardId, boardId)));
  if (!chat) return null;
  const found = await ctx.db
    .select({ id: chatMessages.id, seq: chatMessages.seq, text: chatMessages.text, sources: chatMessages.sources, complete: chatMessages.complete })
    .from(chatMessages)
    .where(messagesOf(ctx, chatId))
    .orderBy(asc(chatMessages.seq));
  return { ...chat, messages: found.map(({ seq, ...message }) => ({ role: roleOf(seq), ...message })) };
}

/** Holds the chat until the transaction ends, so that changes to it from two windows take turns. */
async function lockChat(ctx: WorkspaceContext, chatId: string) {
  const [chat] = await ctx.db
    .select({ id: chats.id, boardId: chats.boardId, title: chats.title, drafts: chats.drafts, memory: chats.memory })
    .from(chats)
    .where(thisChat(ctx, chatId))
    .for("update");
  return chat;
}

/** What someone first asked, cut to fit a list. */
export function titleFrom(message: string): string {
  const line = message.trim().split("\n", 1)[0]!.replace(/\s+/g, " ");
  const letters = [...line];
  return storable(letters.length > 60 ? `${letters.slice(0, 59).join("").trimEnd()}…` : line) || "New chat";
}

export interface Turn extends ChatSummary {
  /** Where the answer goes. */
  replySeq: number;
  /** The conversation so far, ending with what is to be answered. */
  messages: { role: "user" | "assistant"; text: string }[];
  /** Waiting drafts that may repeat content which the chat may no longer send. */
  hidden: string[];
}

/** The chat and place of a message that the browser sent before, if it was saved. */
async function findQuestion(ctx: WorkspaceContext, boardId: string, messageId: string) {
  const [found] = await ctx.db
    .select({ chatId: chatMessages.chatId, seq: chatMessages.seq })
    .from(chatMessages)
    .innerJoin(chats, and(eq(chats.workspaceId, chatMessages.workspaceId), eq(chats.id, chatMessages.chatId)))
    .where(and(eq(chatMessages.workspaceId, ctx.workspace.id), eq(chatMessages.id, messageId), eq(chats.boardId, boardId)));
  return found;
}

/**
 * Saves what the person wrote, in a new chat unless `chatId` is given. A message that is already saved is answered again
 * in its own place. What was said while the chat could read content is left out unless it still can.
 */
export async function takeTurn(
  ctx: WorkspaceContext,
  boardId: string,
  { chatId, messageId, message, canRead }: { chatId?: string; messageId: string; message: string; canRead: boolean },
): Promise<Turn> {
  const known = await findQuestion(ctx, boardId, messageId);
  const current = known?.chatId ?? chatId;
  let chat: ChatSummary;
  let hidden: string[] = [];
  if (current) {
    const found = await lockChat(ctx, current);
    if (!found || found.boardId !== boardId) throw new UserError(GONE);
    chat = { id: found.id, title: found.title };
    if (!canRead) hidden = found.drafts.filter(({ fromContent, added }) => fromContent && !added).map(({ id }) => id);
    await ctx.db.update(chats).set({ updatedAt: new Date() }).where(thisChat(ctx, current));
  } else {
    const mine = and(eq(chats.workspaceId, ctx.workspace.id), eq(chats.userId, ctx.userId), eq(chats.boardId, boardId));
    if ((await ctx.db.$count(chats, mine)) >= MOST_CHATS) throw new UserError(`You can keep ${MOST_CHATS} chats on a board. Delete some first.`);
    const [created] = await ctx.db
      .insert(chats)
      .values({ workspaceId: ctx.workspace.id, boardId, userId: ctx.userId, title: titleFrom(message) })
      .returning({ id: chats.id, title: chats.title });
    chat = created!;
  }
  const [last] = await ctx.db
    .select({ seq: sql<number | null>`max(${chatMessages.seq})` })
    .from(chatMessages)
    .where(messagesOf(ctx, chat.id));
  const end = last?.seq ?? 0;
  // An answer still on its way leaves its number free.
  const asked = known?.seq ?? end + (end % 2 ? 2 : 1);
  if (!known) {
    if (asked > MOST_MESSAGES) throw new UserError("This chat has grown too long. Start a new one.");
    await ctx.db.insert(chatMessages).values({ id: messageId, workspaceId: ctx.workspace.id, chatId: chat.id, seq: asked, text: storable(message) });
  } else {
    const [answer] = await ctx.db.select({ complete: chatMessages.complete }).from(chatMessages).where(and(messagesOf(ctx, chat.id), eq(chatMessages.seq, asked + 1)));
    if (answer?.complete) throw new UserError("That message already has an answer. Reload the page to see it.");
  }
  const before = await ctx.db
    .select({ seq: chatMessages.seq, text: chatMessages.text })
    .from(chatMessages)
    .where(and(messagesOf(ctx, chat.id), lte(chatMessages.seq, asked), canRead ? undefined : not(chatMessages.fromContent)))
    .orderBy(desc(chatMessages.seq))
    .limit(HISTORY);
  return {
    ...chat,
    replySeq: asked + 1,
    hidden,
    messages: before.reverse().filter(({ text }) => text.trim()).map(({ seq, text }) => ({ role: roleOf(seq), text })),
  };
}

/** Saves an answer, unless the chat is gone or a complete one is already there. */
export async function saveReply(ctx: WorkspaceContext, turn: Pick<Turn, "id" | "replySeq">, reply: { text: string; sources: Source[]; complete: boolean; fromContent: boolean }): Promise<void> {
  if (!(await lockChat(ctx, turn.id))) return;
  const values = { text: storable(reply.text.slice(0, MAX_TEXT)), sources: storableJson(reply.sources), complete: reply.complete, fromContent: reply.fromContent };
  const m = chatMessages;
  await ctx.db
    .insert(m)
    .values({ workspaceId: ctx.workspace.id, chatId: turn.id, seq: turn.replySeq, ...values })
    .onConflictDoUpdate({ target: [m.workspaceId, m.chatId, m.seq], set: values, setWhere: sql`not ${m.complete}` });
}

/** Done ones first, as in the chat itself. */
const withDone = <T>(done: T[], waiting: T[]): T[] => [...done.slice(-MOST_DONE), ...waiting];

/** Replaces the drafts on offer, and returns them. Those that became tasks stay listed. */
export async function saveDrafts(ctx: WorkspaceContext, chatId: string, drafts: SavedDraft[]): Promise<SavedDraft[]> {
  const chat = await lockChat(ctx, chatId);
  if (!chat) return drafts;
  const done = chat.drafts.filter(({ added }) => added);
  const taken = new Set(done.map(({ id }) => id));
  // One that was added in another window meanwhile is a new draft from here on.
  const waiting = drafts.map((draft) => (taken.has(draft.id) ? { ...draft, id: crypto.randomUUID() } : draft));
  await ctx.db.update(chats).set({ drafts: storableJson(withDone(done, waiting)) }).where(thisChat(ctx, chatId));
  return waiting;
}

/** Adds suggestions the chat does not hold yet, and returns those. */
export async function saveSuggestions(ctx: WorkspaceContext, chatId: string, suggestions: MemorySuggestion[]): Promise<MemorySuggestion[]> {
  const chat = await lockChat(ctx, chatId);
  if (!chat) return suggestions;
  const known = new Set(chat.memory.map(({ entry }) => entry.trim().toLowerCase()));
  const fresh = suggestions.filter(({ entry }) => !known.has(entry.toLowerCase()));
  if (fresh.length) await ctx.db.update(chats).set({ memory: storableJson([...chat.memory, ...fresh].slice(-MOST_DONE)) }).where(thisChat(ctx, chatId));
  return fresh;
}

/**
 * Keeps what the person changed by hand. Only the drafts and suggestions named are touched: another window may have
 * brought new ones that this one has not seen.
 */
export async function keepSuggestions(ctx: WorkspaceContext, input: z.output<typeof keepSuggestionsInput>): Promise<void> {
  const chat = await lockChat(ctx, input.chatId);
  if (!chat) throw new UserError(GONE);
  const removed = new Set(input.removed);
  const done = chat.drafts.filter(({ added }) => added);
  const waiting = chat.drafts.filter(({ id, added }) => !added && !removed.has(id));
  for (const draft of input.drafts) {
    if (done.some(({ id }) => id === draft.id)) continue;
    const at = waiting.findIndex(({ id }) => id === draft.id);
    // Earlier drafts that were brought back are no longer in the list.
    if (at < 0) waiting.push({ ...draft, fromContent: draft.fromContent ?? true });
    else waiting[at] = { ...draft, fromContent: waiting[at]!.fromContent };
  }
  if (waiting.length > MAX_DRAFTS) throw new UserError(`A chat can hold ${MAX_DRAFTS} drafts. Add or discard some first.`);
  const changed = new Map(input.memory.map((item) => [item.id, item]));
  const memory = chat.memory
    .filter(({ id }) => !removed.has(id))
    .map((item) => {
      const next = changed.get(item.id);
      // What is in board memory stays marked, so that it is not offered again.
      return next ? { ...item, entry: next.entry, saved: item.saved || next.saved } : item;
    });
  await ctx.db
    .update(chats)
    .set({ drafts: storableJson<SavedDraft[]>(withDone(done, waiting)), memory: storableJson<SavedSuggestion[]>(memory) })
    .where(thisChat(ctx, input.chatId));
}

/** Makes a draft into a task with `create`, or returns the task it already became. */
export async function addOnce(
  ctx: WorkspaceContext,
  { chatId, draftId, title }: { chatId: string; draftId: string; title: string },
  create: () => Promise<AddedTask>,
): Promise<AddedTask> {
  const chat = await lockChat(ctx, chatId);
  // Nothing would stop it from being added twice.
  if (!chat) throw new UserError(GONE);
  const draft = chat.drafts.find(({ id }) => id === draftId);
  if (draft?.added) return draft.added;
  const { key, number } = await create();
  const added: SavedDraft = {
    // The rest is in the task now.
    ...{ id: draftId, title, description: "", columnId: "", priority: "none", dueDate: null, labelIds: [], assigneeIds: [], similar: null, notes: [] },
    added: { key, number },
  };
  const done = [...chat.drafts.filter((one) => one.added), added];
  const waiting = chat.drafts.filter((one) => !one.added && one.id !== draftId);
  await ctx.db.update(chats).set({ drafts: storableJson(withDone(done, waiting)) }).where(thisChat(ctx, chatId));
  return { key, number };
}

export async function renameChat(ctx: WorkspaceContext, { chatId, title }: z.output<typeof renameChatInput>): Promise<void> {
  const changed = await ctx.db.update(chats).set({ title: storable(title) }).where(thisChat(ctx, chatId)).returning({ id: chats.id });
  if (!changed.length) throw new UserError(GONE);
}

export async function deleteChat(ctx: WorkspaceContext, { chatId }: z.output<typeof chatIdInput>): Promise<void> {
  await ctx.db.delete(chats).where(thisChat(ctx, chatId));
}
