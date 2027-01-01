"use server";

import { z } from "zod";
import { type ActionState, runAction } from "@/lib/action";
import { chatModel } from "@/lib/ai";
import { requireUser } from "@/lib/auth/session";
import { withWorkspace } from "@/lib/db/tenant";
import { workspaceAction } from "@/lib/workspace-action";
import { allowChat, allowChatInput, allowChatReading, countCard } from "@/services/ai-usage";
import { addOnce, chatIdInput, deleteChat, keepSuggestions, keepSuggestionsInput, renameChat, renameChatInput } from "@/services/chats";
import { createTask, detailedTaskInput, taskError } from "@/services/tasks";

export async function allowChatAction(slug: string, input: z.input<typeof allowChatInput>): Promise<ActionState> {
  return workspaceAction(slug, allowChatInput, input, allowChat);
}

export async function allowChatReadingAction(slug: string, input: z.input<typeof allowChatInput>): Promise<ActionState> {
  return workspaceAction(slug, allowChatInput, input, allowChatReading);
}

const addDraftInput = detailedTaskInput.extend({
  /** Where the draft is saved, so that it cannot be added twice. */
  from: z.object({ chatId: z.uuid(), draftId: z.string().min(1).max(40) }),
});

/** Puts a draft on the board, as a task like any other. */
export async function addDraftAction(slug: string, input: z.input<typeof addDraftInput>): Promise<ActionState> {
  return workspaceAction(
    slug,
    addDraftInput,
    input,
    async (ctx, { from, ...task }) => ({
      created: await addOnce(ctx, { ...from, title: task.title }, async () => {
        const created = await createTask(ctx, task);
        const chat = chatModel();
        if (chat) await countCard(ctx, "chat", chat.name);
        return created;
      }),
    }),
    taskError,
    true,
  );
}

/** Saves edits to drafts as they are made. Nothing else on the page shows them, so nothing is refreshed. */
export async function keepSuggestionsAction(slug: string, input: z.input<typeof keepSuggestionsInput>): Promise<ActionState> {
  const user = await requireUser();
  return runAction(keepSuggestionsInput, input, async (parsed) => {
    await withWorkspace(user.id, slug, (ctx) => keepSuggestions(ctx, parsed));
    return {};
  });
}

export async function renameChatAction(slug: string, input: z.input<typeof renameChatInput>): Promise<ActionState> {
  return workspaceAction(slug, renameChatInput, input, renameChat);
}

export async function deleteChatAction(slug: string, input: z.input<typeof chatIdInput>): Promise<ActionState> {
  return workspaceAction(slug, chatIdInput, input, deleteChat);
}
