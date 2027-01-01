import { z } from "zod";
import { PRIORITIES } from "./roles";

/* What the browser and the chat route send each other, and what is saved of it for the person who chats. */

/** A task the chat suggests. It is on nobody's board until someone adds it. */
export const draftSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().max(500),
  description: z.string().max(20_000),
  columnId: z.string().max(40),
  priority: z.enum(PRIORITIES),
  dueDate: z.iso.date().nullable(),
  labelIds: z.array(z.uuid()).max(50),
  assigneeIds: z.array(z.uuid()).max(50),
});
export type Draft = z.infer<typeof draftSchema>;

export interface SuggestedDraft extends Draft {
  /** An existing task that may already cover it. */
  similar: { key: string; title: string; archived: boolean } | null;
  /** What could not be matched to the board, in plain words. */
  notes: string[];
}

/** A task that came from a draft. */
export interface AddedTask {
  key: string;
  number: number;
}
export interface SavedDraft extends SuggestedDraft {
  added?: AddedTask;
  /** Made while the chat could read content, which it may repeat. */
  fromContent?: boolean;
}

export const MAX_DRAFTS = 15;
export const MAX_MESSAGE = 20_000;
export const MAX_BOARD_MEMORY = 10_000;
export const MAX_MEMORY_ENTRY = 1_000;
export const MAX_MEMORY_SUGGESTIONS = 5;

export interface BoardMemoryData {
  content: string;
  version: number;
}

export interface MemorySuggestion {
  id: string;
  entry: string;
  reason?: string;
}
export type SavedSuggestion = MemorySuggestion & { saved?: boolean };

/** Something on the board that was read for an answer. Plank fills these in, never the model. */
export type Source = { kind: "task"; key: string; number: number; title: string } | { kind: "page"; id: string; title: string };

/** What the browser needs to offer the chat. */
export interface ChatOffer {
  /** Who receives what people type, such as Anthropic. */
  service: string;
  /** Used of the person's monthly allowance. */
  percent: number;
  instanceFull: boolean;
  /** When allowances start again, such as 1 January. */
  resets: string;
  /** Whether it may read descriptions, comments and the knowledgebase. */
  reads: boolean;
}

export interface ChatSummary {
  id: string;
  title: string;
}
export interface SavedMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources: Source[];
  complete: boolean;
}
export interface SavedChat extends ChatSummary {
  messages: SavedMessage[];
  drafts: SavedDraft[];
  memory: SavedSuggestion[];
}

export const chatInput = z.object({
  board: z.string().max(10),
  /** The person's own date, for "by Friday". */
  today: z.iso.date(),
  /** Left out to start a new chat. What was said before is read from the database, never taken from the browser. */
  chatId: z.uuid().optional(),
  /** Chosen by the browser. Sent again, the message is not saved twice, and an answer that was cut short is replaced. */
  messageId: z.uuid(),
  message: z.string().trim().min(1).max(MAX_MESSAGE, "Use 20,000 characters or fewer."),
  /** Drafts still waiting, as they stand after any edits by hand. */
  drafts: z.array(draftSchema).max(MAX_DRAFTS),
});
export type ChatInput = z.infer<typeof chatInput>;

/** One line of the response. */
export type ChatEvent =
  /** The chat the message was saved in. Comes first. */
  | ({ type: "chat" } & ChatSummary)
  | { type: "status"; text: string }
  | { type: "text"; delta: string }
  /** The complete new list, and what the assistant says about it. */
  | { type: "drafts"; message: string; drafts: SavedDraft[] }
  /** Suggested additions to board memory, waiting for the person to review and save. */
  | { type: "memory"; suggestions: MemorySuggestion[] }
  /** Everything read for this answer so far. */
  | { type: "sources"; sources: Source[] }
  | { type: "error"; message: string }
  | { type: "done"; percent: number };
