"use server";

import { revalidatePath } from "next/cache";
import { type ActionState, formAction } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { limitsError, limitsInput, saveLimits } from "@/services/ai-usage";

export async function saveLimitsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  return formAction(
    limitsInput,
    form,
    async (limits) => {
      await withUser(user.id, (db) => saveLimits(db, limits));
      revalidatePath("/operator/ai");
      return { success: "Saved." };
    },
    limitsError,
  );
}
