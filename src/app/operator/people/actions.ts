"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, formAction } from "@/lib/action";
import { getSession, requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";

const input = z.object({ person: z.uuid(), operation: z.enum(["grant", "revoke", "signout"]) });

export async function managePerson(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const session = await getSession();
  if (!session) return { error: "Sign in again." };
  return formAction(input, form, async ({ person, operation }) => {
    const result = await withUser(user.id, db => db.execute<{ ok: boolean }>(
      sql`select app.manage_person(${session.session.id}, ${person}, ${operation}) as ok`,
    ));
    revalidatePath("/operator/people");
    if (!result.rows[0]?.ok) return { error: "No change made. Check the account and sign in again with a passkey." };
    return { success: operation === "signout" ? "Browser sessions ended." : "Operator access updated. Browser sessions ended." };
  });
}
