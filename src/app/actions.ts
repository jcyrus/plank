"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, formAction } from "@/lib/action";
import { getUser, requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { safePath } from "@/lib/safe-path";
import { acceptInvitation } from "@/services/members";
import {
  createWorkspace,
  newWorkspaceInput,
  personNameInput,
  setOwnName,
  workspaceCreationError,
} from "@/services/workspaces";

export async function saveNameAction(next: string, _state: ActionState, form: FormData): Promise<ActionState> {
  const user = await getUser();
  if (!user) redirect("/login");
  return formAction(personNameInput, form, async (input) => {
    await withUser(user.id, (db) => setOwnName(db, user.id, input));
    redirect(safePath(next));
  });
}

export async function createWorkspaceAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  return formAction(
    newWorkspaceInput,
    form,
    async (input) => {
      await withUser(user.id, (db) => createWorkspace(db, input));
      redirect(`/w/${input.slug}`);
    },
    workspaceCreationError,
  );
}

export async function acceptInvitationAction(token: string): Promise<ActionState> {
  const user = await getUser();
  if (!user) redirect("/login");
  return formAction(z.object({}), new FormData(), async () => {
    const destination = await withUser(user.id, (db) => acceptInvitation(db, token));
    if (!destination) return { error: "This invitation is no longer valid. Ask for a new one." };
    redirect(`/w/${destination}`);
  });
}
