"use server";

import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import {
  allowAssistantWrites,
  allowAssistants,
  allowAssistantsInput,
  assistantInput,
  disconnectAssistant,
  setUsedHere,
  useHereInput,
} from "@/services/assistants";

export async function allowAssistantsAction(slug: string, input: z.input<typeof allowAssistantsInput>): Promise<ActionState> {
  return workspaceAction(slug, allowAssistantsInput, input, allowAssistants);
}

export async function allowAssistantWritesAction(slug: string, input: z.input<typeof allowAssistantsInput>): Promise<ActionState> {
  return workspaceAction(slug, allowAssistantsInput, input, allowAssistantWrites);
}

export async function setUsedHereAction(slug: string, input: z.input<typeof useHereInput>): Promise<ActionState> {
  return workspaceAction(slug, useHereInput, input, setUsedHere);
}

export async function disconnectAssistantAction(slug: string, input: z.input<typeof assistantInput>): Promise<ActionState> {
  return workspaceAction(slug, assistantInput, input, disconnectAssistant);
}
