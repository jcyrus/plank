"use server";

import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { chatModel } from "@/lib/ai";
import { workspaceAction } from "@/lib/workspace-action";
import { allowChat, allowChatInput, countCard } from "@/services/ai-usage";
import { createTask, detailedTaskInput, taskError } from "@/services/tasks";

export async function allowChatAction(slug: string, input: z.input<typeof allowChatInput>): Promise<ActionState> {
  return workspaceAction(slug, allowChatInput, input, allowChat);
}

/** Puts a draft on the board, as a task like any other. */
export async function addDraftAction(slug: string, input: z.input<typeof detailedTaskInput>): Promise<ActionState> {
  return workspaceAction(
    slug,
    detailedTaskInput,
    input,
    async (ctx, parsed) => {
      const { key, number } = await createTask(ctx, parsed);
      const chat = chatModel();
      if (chat) await countCard(ctx, "chat", chat.name);
      return { created: { key, number } };
    },
    taskError,
    true,
  );
}
