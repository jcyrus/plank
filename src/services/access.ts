import { and, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { boardMemberships, boards, memberships } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { WORKSPACE_ROLES, type BoardRole } from "@/lib/roles";
import { UserError } from "./errors";
import { takeTurns } from "./ordering";
import { requireAdmin } from "./workspaces";

export const visibilityInput = z.object({ boardId: z.uuid(), visibility: z.enum(["workspace", "restricted"]) });
export const boardMemberInput = z.object({
  boardId: z.uuid(),
  userId: z.uuid(),
  role: z.enum(WORKSPACE_ROLES).nullable(),
});

export async function effectiveRole(ctx: WorkspaceContext, expression: SQL) {
  const { rows } = await ctx.db.execute<{ role: BoardRole | null }>(sql`select ${expression} as role`);
  return rows[0]?.role ?? null;
}
export function boardRole(ctx: WorkspaceContext, id: string) {
  return effectiveRole(ctx, sql`app.board_role(${id})`);
}
export async function requireBoardAdmin(ctx: WorkspaceContext, id: string) {
  if ((await boardRole(ctx, id)) !== "admin") throw new UserError("Only board admins can do that.");
}
export async function requireEditor(ctx: WorkspaceContext, expression: SQL, missing = "That task no longer exists.") {
  const role = await effectiveRole(ctx, expression);
  if (!role) throw new UserError(missing);
  if (role === "viewer") throw new UserError("Viewers can read tasks but not change them.");
  return role;
}
export async function setVisibility(ctx: WorkspaceContext, { boardId, visibility }: z.infer<typeof visibilityInput>) {
  requireAdmin(ctx);
  await takeTurns(ctx.db, boardId);
  const changed = await ctx.db
    .update(boards)
    .set({ visibility })
    .where(and(eq(boards.workspaceId, ctx.workspace.id), eq(boards.id, boardId)))
    .returning({ id: boards.id });
  if (!changed.length) throw new UserError("Board no longer available.");
}
export async function setBoardMember(
  ctx: WorkspaceContext,
  { boardId, userId, role }: z.infer<typeof boardMemberInput>,
) {
  await takeTurns(ctx.db, boardId);
  await requireBoardAdmin(ctx, boardId);
  const workspaceId = ctx.workspace.id;
  const [target] = await ctx.db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)));
  if (!target || target.role === "admin" || userId === ctx.userId)
    throw new UserError("You cannot change this person's board role.");
  const g = boardMemberships;
  if (role)
    await ctx.db
      .insert(g)
      .values({ workspaceId, boardId, userId, role })
      .onConflictDoUpdate({ target: [g.workspaceId, g.boardId, g.userId], set: { role } });
  else await ctx.db.delete(g).where(and(eq(g.workspaceId, workspaceId), eq(g.boardId, boardId), eq(g.userId, userId)));
}
