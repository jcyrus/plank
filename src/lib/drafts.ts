import { z } from "zod";
import { PRIORITIES } from "./roles";

/* What the browser and the chat route send each other. Nothing here is saved. */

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

export const chatInput = z.object({
  board: z.string().max(10),
  /** The person's own date, for "by Friday". */
  today: z.iso.date(),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(MAX_MESSAGE, "Use 20,000 characters or fewer.") }))
    .min(1)
    .max(200)
    .refine((messages) => messages.at(-1)?.role === "user"),
  /** Drafts still waiting, as they stand after any edits by hand. */
  drafts: z.array(draftSchema).max(MAX_DRAFTS),
});
export type ChatInput = z.infer<typeof chatInput>;

/** One line of the response. */
export type ChatEvent =
  | { type: "status"; text: string }
  | { type: "text"; delta: string }
  /** The complete new list, and what the assistant says about it. */
  | { type: "drafts"; message: string; drafts: SuggestedDraft[] }
  /** Suggested additions to board memory, waiting for the person to review and save. */
  | { type: "memory"; suggestions: MemorySuggestion[] }
  | { type: "error"; message: string }
  | { type: "done"; percent: number };
