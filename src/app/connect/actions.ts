"use server";

import type { z } from "zod";
import { type ActionState, runAction } from "@/lib/action";
import { requestingAssistant } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { connectAssistant, connectInput } from "@/services/assistants";
import { UserError } from "@/services/errors";

/** Saves which workspaces the assistant may use. It still has no access until the request is approved. */
export async function chooseWorkspacesAction(input: z.input<typeof connectInput>): Promise<ActionState> {
  const user = await requireUser();
  return runAction(connectInput, input, async ({ query, workspaceIds }) => {
    const params = new URLSearchParams(query);
    const assistant = await requestingAssistant(params);
    if (!assistant) throw new UserError("This request has expired. Go back to your assistant and connect Plank again.");
    await withUser(user.id, (db) => connectAssistant(db, assistant.clientId, workspaceIds, (params.get("scope") ?? "").split(" ")));
    return {};
  });
}
