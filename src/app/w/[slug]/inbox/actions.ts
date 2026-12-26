"use server";

import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import { markRead, markReadInput } from "@/services/notifications";

export async function markReadAction(slug: string, input: z.input<typeof markReadInput>): Promise<ActionState> {
  return workspaceAction(slug, markReadInput, input, markRead);
}
