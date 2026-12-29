import type { Metadata } from "next";
import { Sidebar } from "@/components/common/sidebar";
import { WorkspaceShell } from "@/components/common/workspace-shell";
import { aiService } from "@/lib/ai";
import { requireUser } from "@/lib/auth/session";
import { loadWorkspace } from "@/lib/workspace-page";
import { chatAllowed, myAllowance } from "@/services/ai-usage";
import { listSidebarBoards } from "@/services/boards";
import { countUnread } from "@/services/notifications";
import { isOperator, listDestinations } from "@/services/workspaces";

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
    guest: ctx.role === "guest",
    isAdmin: ctx.role === "admin",
    workspaces: await listDestinations(ctx.db, user.id),
    canCreate: await isOperator(ctx.db),
    boards: await listSidebarBoards(ctx),
    unread: await countUnread(ctx),
    allowance: ctx.role !== "guest" && aiService() && ctx.role !== "viewer" && (await chatAllowed(ctx)) ? await myAllowance(ctx.db) : null,
  }));
  return (
    <WorkspaceShell sidebar={<Sidebar {...props} user={{ name: user.name, email: user.email }} />}>
      {children}
    </WorkspaceShell>
  );
}
