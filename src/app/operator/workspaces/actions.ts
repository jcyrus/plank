"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, formAction } from "@/lib/action";
import { getSession, requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { ACCENTS } from "@/lib/roles";
import { workspaceSettingsInput } from "@/services/workspaces";

const input = workspaceSettingsInput.extend({ id: z.uuid(), oldName: z.string().max(80), oldAccent: z.enum(ACCENTS) });

export async function editWorkspace(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const sid = (await getSession())?.session.id;
  if (!sid) return { error: "Sign in again." };
  return formAction(input, form, async ({ id, oldName, oldAccent, name, accent }) => {
    if (oldName === name && oldAccent === accent) return { error: "Change the name or flag colour first." };
    const result = await withUser(user.id, db => db.execute<{ ok: boolean }>(
      sql`select app.edit_workspace(${sid}, ${id}, ${oldName}, ${oldAccent}, ${name}, ${accent}) as ok`,
    ));
    if (!result.rows[0]?.ok) return { error: "The workspace changed or your passkey sign-in expired. Reload before trying again." };
    revalidatePath("/operator", "layout");
    return { success: "Workspace updated." };
  });
}
