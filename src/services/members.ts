import { hashPassword } from "better-auth/crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx, WorkspaceContext } from "@/lib/db/tenant";
import { boardGuests, boards, invitations, memberships, users } from "@/lib/db/schema";
import { type Accent, WORKSPACE_ROLES, type WorkspaceRole } from "@/lib/roles";
import { createToken, hashToken } from "@/lib/tokens";
import { constraintOf, UserError } from "./errors";
import { takeTurns } from "./ordering";
import { isOperator, requireAdmin } from "./workspaces";

const INVITATION_DAYS = 7;
const role = z.enum(WORKSPACE_ROLES, "Choose a role.");

export const inviteInput = z.object({
  boardId: z.uuid().optional(),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  role,
});
export const passwordMemberInput = inviteInput.omit({ boardId: true }).extend({
  name: z.string().trim().max(100).optional(),
});

export async function createPasswordMember(ctx: WorkspaceContext, input: z.infer<typeof passwordMemberInput>) {
  requireAdmin(ctx);
  if (!(await isOperator(ctx.db))) throw new UserError("Only instance operators can create accounts.");
  const password = createToken().slice(0, 22);
  const name = input.name || input.email.split("@")[0]!.slice(0, 100);
  const hash = await hashPassword(password);
  const result = await ctx.db.execute<{ created: boolean }>(
    sql`select app.create_password_member(${input.email}, ${name}, ${input.role}, ${hash}) as created`,
  );
  if (!result.rows[0]?.created) throw new UserError("This account already exists. Send an invitation instead.");
  return password;
}

export const changeRoleInput = z.object({ userId: z.uuid(), role });
export const removeMemberInput = z.object({ userId: z.uuid() });
export const invitationIdInput = z.object({ invitationId: z.uuid() });

export interface Member {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
}
export interface PendingInvitation {
  id: string;
  email: string;
  role: WorkspaceRole;
  expired: boolean;
  boardId: string | null;
  boardKey: string | null;
  boardName: string | null;
}
export interface InvitationPreview {
  boardName: string | null;
  workspaceName: string;
  workspaceSlug: string;
  accent: Accent;
  email: string;
  role: WorkspaceRole;
}

export function listMembers({ db, workspace }: WorkspaceContext): Promise<Member[]> {
  return db
    .select({ id: users.id, name: users.name, email: users.email, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspace.id))
    .orderBy(asc(memberships.role), asc(sql`lower(${users.name})`), asc(users.email));
}

/** Empty for anyone but admins. */
export function listInvitations({ db, workspace }: WorkspaceContext, scope: { boardId: string } | "all" | "workspace" = "workspace"): Promise<PendingInvitation[]> {
  return db
    .select({
      id: invitations.id,
      boardId: invitations.boardId,
      boardName: boards.name,
      boardKey: boards.key,
      email: invitations.email,
      role: invitations.role,
      expired: sql<boolean>`${invitations.expiresAt} <= now()`,
    })
    .from(invitations)
    .leftJoin(boards, and(eq(boards.workspaceId, invitations.workspaceId), eq(boards.id, invitations.boardId)))
    .where(and(
      eq(invitations.workspaceId, workspace.id),
      scope === "all" ? undefined : scope === "workspace" ? isNull(invitations.boardId) : eq(invitations.boardId, scope.boardId),
      isNull(invitations.acceptedAt),
    ))
    .orderBy(asc(invitations.email));
}

// A resend replaces a row. Keep guest cleanup from missing the replacement
// if it starts while the previous invitation is being deleted.
async function lockInvitations(ctx: WorkspaceContext) {
  requireAdmin(ctx);
  await takeTurns(ctx.db, `invitations:${ctx.workspace.id}`);
}

export async function inviteMember(ctx: WorkspaceContext, input: z.infer<typeof inviteInput>): Promise<string> {
  await lockInvitations(ctx);
  await ctx.db
    .delete(invitations)
    .where(
      and(
        eq(invitations.workspaceId, ctx.workspace.id),
        eq(invitations.email, input.email),
        input.boardId ? eq(invitations.boardId, input.boardId) : isNull(invitations.boardId),
        isNull(invitations.acceptedAt),
      ),
    );
  return issueInvitation(ctx, input);
}

export async function resendInvitation(ctx: WorkspaceContext, { invitationId }: z.infer<typeof invitationIdInput>) {
  await lockInvitations(ctx);
  // Claim exactly the pending row the admin saw. A failed replacement rolls this back.
  const [previous] = await deletePendingInvitation(ctx, invitationId)
    .returning({ email: invitations.email, role: invitations.role, boardId: invitations.boardId });
  if (!previous) throw new UserError("This invitation is no longer pending. Refresh to see current invitations.");
  const input = { ...previous, boardId: previous.boardId ?? undefined };
  return { ...input, token: await issueInvitation(ctx, input) };
}

async function issueInvitation(ctx: WorkspaceContext, input: z.infer<typeof inviteInput>) {
  const { db, workspace, userId } = ctx;
  if (input.boardId) {
    if (input.role !== "member") throw new UserError("Guests have the Member role.");
    const guests = await listGuests(ctx, input.boardId);
    if (guests.some((guest) => guest.email === input.email)) throw new UserError("Already a guest on this board.");
  }
  const existing = await db
    .select({ id: users.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, workspace.id), eq(users.email, input.email)));
  if (existing.length) throw new UserError(`${input.email} is already in this workspace.`);

  const token = createToken();
  await db.insert(invitations).values({
    workspaceId: workspace.id,
    email: input.email,
    role: input.role,
    boardId: input.boardId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
    invitedBy: userId,
  });
  return token;
}

export async function revokeInvitation(
  ctx: WorkspaceContext,
  input: z.infer<typeof invitationIdInput>,
): Promise<void> {
  await lockInvitations(ctx);
  const result = await deletePendingInvitation(ctx, input.invitationId);
  if (!result.rowCount) throw new UserError("This invitation is no longer pending. Refresh to see current invitations.");
}

function deletePendingInvitation(ctx: WorkspaceContext, invitationId: string) {
  return ctx.db
    .delete(invitations)
    .where(
      and(
        eq(invitations.workspaceId, ctx.workspace.id),
        eq(invitations.id, invitationId),
        isNull(invitations.acceptedAt),
      ),
    );
}

export async function changeRole(ctx: WorkspaceContext, input: z.infer<typeof changeRoleInput>): Promise<void> {
  requireAdmin(ctx);
  const changed = await ctx.db
    .update(memberships)
    .set({ role: input.role })
    .where(and(eq(memberships.workspaceId, ctx.workspace.id), eq(memberships.userId, input.userId)))
    .returning({ userId: memberships.userId });
  if (!changed.length) throw new UserError("That person is no longer in this workspace.");
}

export async function removeMember(ctx: WorkspaceContext, input: z.infer<typeof removeMemberInput>): Promise<void> {
  requireAdmin(ctx);
  await ctx.db
    .delete(memberships)
    .where(and(eq(memberships.workspaceId, ctx.workspace.id), eq(memberships.userId, input.userId)));
}

export function membershipError(error: unknown): unknown {
  switch (constraintOf(error)) {
    case "memberships_keep_last_admin":
      return new UserError("A workspace needs at least one admin. Make someone else an admin first.");
    case "pending_guest_idx":
    case "invitations_one_pending_idx":
      return new UserError("Someone just invited that address. Refresh to see it.");
    case "invitations_daily_limit":
      return new UserError("This workspace has sent 50 invitations today. Try again tomorrow.");
    default:
      return error;
  }
}

export async function previewInvitation(db: Tx, token: string): Promise<InvitationPreview | null> {
  const { rows } = await db.execute<InvitationPreview & Record<string, unknown>>(
    sql`select board_name as "boardName", workspace_name as "workspaceName", workspace_slug as "workspaceSlug", workspace_accent as accent, email, role
        from app.preview_invitation(${hashToken(token)})`,
  );
  return rows[0] ?? null;
}

/** Returns the destination relative to /w/, or null if this user cannot use the token. */
export async function acceptInvitation(db: Tx, token: string): Promise<string | null> {
  const { rows } = await db.execute<{ slug: string | null }>(
    sql`select app.accept_invitation(${hashToken(token)}) as slug`,
  );
  return rows[0]?.slug ?? null;
}

export async function guestBoardName(ctx: WorkspaceContext, boardId: string) {
  requireAdmin(ctx);
  const [board] = await ctx.db.select({ name: boards.name }).from(boards)
    .where(and(eq(boards.workspaceId, ctx.workspace.id), eq(boards.id, boardId)));
  if (!board) throw new UserError("Board no longer available.");
  return board.name;
}

export function listGuests(ctx: WorkspaceContext, boardId: string) {
  requireAdmin(ctx);
  return ctx.db.select({ id: users.id, email: users.email, name: users.name })
    .from(boardGuests).innerJoin(users, eq(users.id, boardGuests.userId))
    .where(and(eq(boardGuests.workspaceId, ctx.workspace.id), eq(boardGuests.boardId, boardId)))
    .orderBy(asc(users.name));
}

export const removeGuestInput = z.object({ boardId: z.uuid(), userId: z.uuid() });

export async function removeGuest(ctx: WorkspaceContext, input: z.infer<typeof removeGuestInput>) {
  requireAdmin(ctx);
  await takeTurns(ctx.db, input.boardId);
  await ctx.db.delete(boardGuests).where(and(eq(boardGuests.workspaceId, ctx.workspace.id),
    eq(boardGuests.boardId, input.boardId), eq(boardGuests.userId, input.userId)));
}

export type DirectoryPerson = Member | (Omit<Member, "role"> & { role: "guest"; boardIds: string[] });

export async function listWorkspaceGuests(ctx: WorkspaceContext) {
  requireAdmin(ctx);
  return ctx.db.select({
    id: users.id, name: users.name, email: users.email,
    role: sql<"guest">`'guest'`,
    boardIds: sql<string[]>`array_agg(${boardGuests.boardId})`,
  }).from(boardGuests).innerJoin(users, eq(users.id, boardGuests.userId))
    .where(eq(boardGuests.workspaceId, ctx.workspace.id))
    .groupBy(users.id, users.name, users.email)
    .orderBy(asc(sql`lower(${users.name})`), asc(users.email));
}

export const manageGuestInput = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("add"), userId: z.uuid(), boardId: z.uuid() }),
  z.object({ operation: z.literal("remove"), userId: z.uuid() }),
  z.object({ operation: z.literal("convert"), userId: z.uuid() }),
]);

export async function manageGuest(ctx: WorkspaceContext, input: z.infer<typeof manageGuestInput>) {
  await lockInvitations(ctx);
  const boardId = input.operation === "add" ? input.boardId : null;
  const { rows } = await ctx.db.execute<{ changed: boolean }>(
    sql`select app.manage_guest(${input.userId}, ${input.operation}, ${boardId}) as changed`,
  );
  if (!rows[0]?.changed) throw new UserError("Guest or board access has changed. Refresh and try again.");
}
