import { KanbanIcon } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { listMyTasks } from "@/services/home";
import { listNotifications } from "@/services/notifications";
import { WorkspaceHome } from "./workspace-home";
import { buttonVariants } from "@/components/ui/button";
import { loadWorkspace } from "@/lib/workspace-page";
import { listBoards } from "@/services/boards";

export const metadata = { title: "Home" };

export default async function WorkspacePage({ params }: PageProps<"/w/[slug]">) {
  const { slug } = await params;
  const user = await requireUser();
  const { boards, tasks, unread, isAdmin } = await loadWorkspace(slug, async (ctx) => ({
    boards: await listBoards(ctx),
    tasks: await listMyTasks(ctx),
    unread: await listNotifications(ctx, { unreadOnly: true, limit: 4 }),
    isAdmin: ctx.role === "admin",
  }));
  if (boards.length) {
    return <WorkspaceHome slug={slug} name={user.name} boards={boards} tasks={tasks} unread={unread} />;
  }
  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <div className="grid max-w-md justify-items-center gap-3 rounded-2xl border border-border/80 bg-card px-8 py-10 text-center shadow-(--card-shadow)">
        <span className="grid size-11 place-items-center rounded-xl bg-column text-primary-text">
          <KanbanIcon aria-hidden className="size-5.5" />
        </span>
        <h1>No boards yet</h1>
        <p className="text-[13.5px] text-muted-foreground">
          {isAdmin
            ? "Create a board for a project or a stream of work. It starts with three columns, which you can change."
            : "Ask a workspace admin to create a board or give you access."}
        </p>
        {isAdmin && (
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Link href={`/w/${slug}/boards/new`} className={buttonVariants()}>
              Create board
            </Link>
            <Link href={`/w/${slug}/import`} className={buttonVariants({ variant: "outline" })}>
              Import from Plane
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
