import type { Metadata } from "next";
import { Sidebar } from "@/components/common/sidebar";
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
    <div className="grid min-h-dvh grid-cols-1 grid-rows-[auto_1fr] md:grid-cols-[14rem_1fr] md:grid-rows-1">
      <Sidebar {...props} user={{ name: user.name, email: user.email }} />
      <main className="min-w-0 p-4 md:p-6">{children}</main>
    </div>
  );
}
