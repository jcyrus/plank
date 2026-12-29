import { eq } from "drizzle-orm";
import { boardMemberships } from "@/lib/db/schema";
import { listBoards } from "@/services/boards";
import { requireUser } from "@/lib/auth/session";
import { notFound } from "next/navigation";
import { loadWorkspace } from "@/lib/workspace-page";
import { listInvitations, listMembers } from "@/services/members";
import { InviteForm, PendingInvitations } from "./invitations";
import { Directory } from "./directory";
export async function People({ slug }: { slug: string }) {
  const user = await requireUser();
  const { members, invitations, boards, grants, isAdmin } = await loadWorkspace(slug, async (ctx) => ctx.role === "guest" ? notFound() : ({
    members: await listMembers(ctx),
    boards: ctx.role === "admin" ? await listBoards(ctx) : [],
    grants:
      ctx.role === "admin"
        ? await ctx.db
            .select({ userId: boardMemberships.userId, boardId: boardMemberships.boardId, role: boardMemberships.role })
            .from(boardMemberships)
            .where(eq(boardMemberships.workspaceId, ctx.workspace.id))
        : [],
    invitations: ctx.role === "admin" ? await listInvitations(ctx) : [],
    isAdmin: ctx.role === "admin",
  }));
  return (
    <div className="grid min-w-0 gap-6">
      {isAdmin && <InviteForm slug={slug} />}
      {invitations.length > 0 && <PendingInvitations slug={slug} invitations={invitations} />}
      <Directory boards={boards} grants={grants} members={members} slug={slug} isAdmin={isAdmin} userId={user.id} />
    </div>
  );
}
