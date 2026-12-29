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
  resendInvitation,
  revokeInvitation,
  invitationIdInput,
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
  return sendInvitation(slug, form, inviteInput, async (ctx, input) => {
    const board = input.boardId ? await guestBoardName(ctx, input.boardId) : undefined;
    return { email: input.email, board, token: await inviteMember(ctx, input) };
  });
}

export async function resendInvitationAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return sendInvitation(slug, form, invitationIdInput, async (ctx, input) => {
    const { email, boardId, token } = await resendInvitation(ctx, input);
    const board = boardId ? await guestBoardName(ctx, boardId) : undefined;
    return { email, board, token };
  });
}

async function sendInvitation<S extends z.ZodType>(
  slug: string,
  form: FormData,
  schema: S,
  issue: (ctx: WorkspaceContext, input: z.output<S>) => Promise<{ email: string; board?: string; token: string }>,
): Promise<ActionState> {
  const user = await requireUser();
  let send: (() => Promise<boolean>) | undefined;
  const state = await workspaceForm(slug, schema, form, async (ctx, data) => {
    const { email, board, token } = await issue(ctx, data);
    const link = `${env().APP_URL}/invite/${token}`;
    const message = invitationEmail({ board, workspace: ctx.workspace.name, inviter: user, url: link });
    send = () => sendMailLogged("invitation", email, message);
    return { success: `Invitation sent to ${email}.`, link };
  });
  // Only once the invitation is committed, so a link is never mailed for a row that rolled back.
  if (state.link && send && !(await send())) {
    return { error: "The invitation is ready, but the email could not be sent. Share the link below instead.", link: state.link };
  }
  return state;
}

export async function revokeInvitationAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceForm(slug, invitationIdInput, form, async (ctx, input) => {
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
