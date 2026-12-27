import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { loadWorkspace } from "@/lib/workspace-page";
import { listInvitations, listMembers } from "@/services/members";
import { InviteForm, PendingInvitations } from "./invitations";
import { MemberRow } from "./member-row";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({ params }: PageProps<"/w/[slug]/members">) {
  const { slug } = await params;
  const user = await requireUser();
  const { members, invitations, isAdmin } = await loadWorkspace(slug, async (ctx) => ({
    members: await listMembers(ctx),
    invitations: ctx.role === "admin" ? await listInvitations(ctx) : [],
    isAdmin: ctx.role === "admin",
  }));
  return (
    <div className="grid max-w-2xl gap-6">
      <h1>Members</h1>
      {isAdmin && <InviteForm slug={slug} />}
      {invitations.length > 0 && <PendingInvitations slug={slug} invitations={invitations} />}
      <section className="grid gap-2.5" aria-labelledby="people">
        <div className="flex items-center gap-2 px-1">
          <h2 id="people">
            {members.length} {members.length === 1 ? "person" : "people"}
          </h2>
        </div>
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
          {members.map((member) => (
            <MemberRow key={member.id} slug={slug} member={member} isSelf={member.id === user.id} canManage={isAdmin} />
          ))}
        </ul>
      </section>
    </div>
  );
}
