"use server";

import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import { markRead, markReadInput, wantEmail, wantEmailInput } from "@/services/notifications";

export async function markReadAction(slug: string, input: z.input<typeof markReadInput>): Promise<ActionState> {
  return workspaceAction(slug, markReadInput, input, markRead);
}

export async function wantEmailAction(slug: string, input: z.input<typeof wantEmailInput>): Promise<ActionState> {
  return workspaceAction(slug, wantEmailInput, input, wantEmail);
}
