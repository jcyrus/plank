"use server";

import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { sendMailLogged } from "@/lib/mail/send";
import { invitationEmail } from "@/lib/mail/templates";
import {
  manageGuest, manageGuestInput,
  guestBoardName, removeGuest, removeGuestInput,
  changeRole,
  changeRoleInput,
  createPasswordMember, passwordMemberInput,
  inviteInput,
  inviteMember,
  membershipError,
  removeMember,
  removeMemberInput,
  revokeInvitation,
  revokeInvitationInput,
} from "@/services/members";
import { workspaceAction } from "@/lib/workspace-action";
import { updateWorkspace, workspaceSettingsInput } from "@/services/workspaces";

const workspaceForm = <S extends z.ZodType>(
  slug: string,
  schema: S,
  form: FormData,
  run: (ctx: WorkspaceContext, input: z.output<S>) => Promise<ActionState>,
): Promise<ActionState> => workspaceAction(slug, schema, Object.fromEntries(form), run, membershipError);

export async function updateWorkspaceAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, workspaceSettingsInput, form, async (ctx, input) => {
    await updateWorkspace(ctx, input);
    return { success: "Changes saved." };
  });
}

export async function createPasswordMemberAction(slug: string, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, passwordMemberInput, form, async (ctx, input) => {
    const password = await createPasswordMember(ctx, input);
    return {
      success: "Member added. Share these details privately. The password is shown only once.",
      credentials: `${env().APP_URL}/login#email=${encodeURIComponent(input.email)}&method=password\nEmail: ${input.email}\nPassword: ${password}`,
    };
  });
}

export async function inviteMemberAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  let send: (() => Promise<boolean>) | undefined;
  const state = await workspaceForm(slug, inviteInput, form, async (ctx, input) => {
    const board = input.boardId ? await guestBoardName(ctx, input.boardId) : undefined;
    const link = `${env().APP_URL}/invite/${await inviteMember(ctx, input)}`;
    const message = invitationEmail({ board, workspace: ctx.workspace.name, inviter: user, url: link });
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

export async function removeGuestAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, removeGuestInput, form, async (ctx, input) => {
    await removeGuest(ctx, input);
    return { success: "Guest removed." };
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

export async function manageGuestAction(slug: string, input: z.infer<typeof manageGuestInput>) {
  return workspaceAction(slug, manageGuestInput, input, manageGuest, membershipError);
}
