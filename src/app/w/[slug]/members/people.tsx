import { requireUser } from "@/lib/auth/session";
import { loadWorkspace } from "@/lib/workspace-page";
import { listInvitations, listMembers } from "@/services/members";
import { InviteForm, PendingInvitations } from "./invitations";
import { Directory } from "./directory";
export async function People({ slug }: { slug: string }) {
  const user = await requireUser();
  const { members, invitations, isAdmin } = await loadWorkspace(slug, async (ctx) => ({
    members: await listMembers(ctx),
    invitations: ctx.role === "admin" ? await listInvitations(ctx) : [],
    isAdmin: ctx.role === "admin",
  }));
  return (
    <div className="grid max-w-2xl gap-6">
      {isAdmin && <InviteForm slug={slug} />}
      {invitations.length > 0 && <PendingInvitations slug={slug} invitations={invitations} />}
      <Directory members={members} slug={slug} isAdmin={isAdmin} userId={user.id} />
    </div>
  );
}
