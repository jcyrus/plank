"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { type ActionState, formAction } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { withWorkspace, type WorkspaceContext } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { sendMailLogged } from "@/lib/mail/send";
import { invitationEmail } from "@/lib/mail/templates";
import {
  changeRole,
  changeRoleInput,
  inviteInput,
  inviteMember,
  membershipError,
  removeMember,
  removeMemberInput,
  revokeInvitation,
  revokeInvitationInput,
} from "@/services/members";
import { updateWorkspace, workspaceSettingsInput } from "@/services/workspaces";

/** Runs a form inside the workspace named by the URL. Membership is checked on every call. */
async function workspaceForm<S extends z.ZodType>(
  slug: string,
  schema: S,
  form: FormData,
  run: (ctx: WorkspaceContext, input: z.output<S>) => Promise<ActionState>,
): Promise<ActionState> {
  const user = await requireUser();
  return formAction(
    schema,
    form,
    async (input) => {
      const result = await withWorkspace(user.id, slug, (ctx) => run(ctx, input));
      revalidatePath("/w/[slug]", "layout");
      return result;
    },
    membershipError,
  );
}

export async function updateWorkspaceAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, workspaceSettingsInput, form, async (ctx, input) => {
    await updateWorkspace(ctx, input);
    return { success: "Changes saved." };
  });
}

export async function inviteMemberAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  let send: (() => Promise<boolean>) | undefined;
  const state = await workspaceForm(slug, inviteInput, form, async (ctx, input) => {
    const link = `${env().APP_URL}/invite/${await inviteMember(ctx, input)}`;
    const message = invitationEmail({ workspace: ctx.workspace.name, inviter: user, url: link });
    send = () => sendMailLogged("invitation", input.email, message);
    return { success: `Invitation sent to ${input.email}.`, link };
  });
  // Only once the invitation is committed, so a link is never mailed for a row that rolled back.
  if (send && !(await send())) {
    return { error: "The invitation is ready, but the email could not be sent. Share the link below instead.", link: state.link };
  }
  return state;
}

export async function revokeInvitationAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, revokeInvitationInput, form, async (ctx, input) => {
    await revokeInvitation(ctx, input);
    return {};
  });
}

export async function changeRoleAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, changeRoleInput, form, async (ctx, input) => {
    await changeRole(ctx, input);
    return { success: "Role changed." };
  });
}

export async function removeMemberAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, removeMemberInput, form, async (ctx, input) => {
    await removeMember(ctx, input);
    return {};
  });
}
