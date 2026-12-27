import type { Metadata } from "next";
import { Sidebar } from "@/components/common/sidebar";
import { WorkspaceShell } from "@/components/common/workspace-shell";
import { requireUser } from "@/lib/auth/session";
import { loadWorkspace } from "@/lib/workspace-page";
import { listBoards } from "@/services/boards";
import { countUnread } from "@/services/notifications";
import { isOperator, listWorkspaces } from "@/services/workspaces";

export async function generateMetadata({ params }: LayoutProps<"/w/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const name = await loadWorkspace(slug, async ({ workspace }) => workspace.name);
  return { title: { default: name, template: `%s · ${name} · Plank` } };
}

export default async function WorkspaceLayout({ children, params }: LayoutProps<"/w/[slug]">) {
  const { slug } = await params;
  const user = await requireUser();
  const props = await loadWorkspace(slug, async (ctx) => ({
    current: ctx.workspace,
    isAdmin: ctx.role === "admin",
    workspaces: await listWorkspaces(ctx.db, user.id),
    canCreate: await isOperator(ctx.db),
    boards: await listBoards(ctx),
    unread: await countUnread(ctx),
  }));
  return (
    <WorkspaceShell sidebar={<Sidebar {...props} user={{ name: user.name, email: user.email }} />}>
      {children}
    </WorkspaceShell>
  );
}
