import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { loadWorkspace } from "@/lib/workspace-page";
import { listBoards } from "@/services/boards";

export default async function WorkspacePage({ params }: PageProps<"/w/[slug]">) {
  const { slug } = await params;
  const { first, isAdmin } = await loadWorkspace(slug, async (ctx) => ({
    first: (await listBoards(ctx))[0],
    isAdmin: ctx.role === "admin",
  }));
  if (first) redirect(`/w/${slug}/b/${first.key}`);
  return (
    <div className="grid max-w-md gap-3">
      <h1>No boards yet</h1>
      <p className="text-muted-foreground">
        {isAdmin
          ? "Create a board for a project or a stream of work. It starts with three columns, which you can change."
          : "A workspace admin needs to create the first board."}
      </p>
      {isAdmin && (
        <Link href={`/w/${slug}/boards/new`} className={buttonVariants({ className: "justify-self-start" })}>
          Create board
        </Link>
      )}
    </div>
  );
}
