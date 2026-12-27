import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Importer } from "@/components/import/importer";
import { PastImports } from "@/components/import/past-imports";
import { loadWorkspace } from "@/lib/workspace-page";
import { type BoardSummary, type BoardColumn, listBoards, listPeople, listColumns } from "@/services/boards";
import { listImports } from "@/services/imports";
import { listMembers } from "@/services/members";

export const metadata: Metadata = { title: "Import tasks" };

export default async function ImportPage({ params }: PageProps<"/w/[slug]/import">) {
  const { slug } = await params;
  const data = await loadWorkspace(slug, async (ctx) => {
    if (ctx.role !== "admin") return null;
    const boards: (BoardSummary & { people: string[]; columns: BoardColumn[] })[] = [];
    for (const board of await listBoards(ctx))
      boards.push({
        ...board,
        people: (await listPeople(ctx, board.id)).map((p) => p.id),
        columns: await listColumns(ctx, board.id),
      });
    const members = (await listMembers(ctx)).map(({ id, name, email, role }) => ({
      admin: role === "admin",
      id,
      name: name || email,
      email,
    }));
    return { boards, members, imports: await listImports(ctx) };
  });
  if (!data) notFound();
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <h1>Import tasks</h1>
      <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
        <Importer slug={slug} boards={data.boards} members={data.members} />
      </section>
      <PastImports slug={slug} imports={data.imports} />
    </div>
  );
}
