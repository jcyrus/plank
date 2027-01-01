import { ArchiveIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadWorkspace } from "@/lib/workspace-page";
import { findBoard } from "@/services/boards";
import { listArchivedPages } from "@/services/pages";

export const metadata: Metadata = { title: "Archived pages" };

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function ArchivedPages({ params }: PageProps<"/w/[slug]/b/[key]/docs/archive">) {
  const { slug, key } = await params;
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = ctx.role === "guest" ? null : await findBoard(ctx, key);
    return board && { board, pages: await listArchivedPages(ctx, board.id) };
  });
  if (!data) notFound();
  const { board, pages } = data;
  return (
    <div className="grid max-w-3xl gap-5">
      <h1>Archived pages</h1>
      {pages.length ? (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
          {pages.map(({ id, title, archivedAt }) => (
            <li key={id}>
              <Link
                href={`/w/${slug}/b/${board.key}/docs/${id}`}
                className="flex items-center gap-3 px-4 py-3 -outline-offset-2 transition-colors duration-150 hover:bg-foreground/[0.03] focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{title}</span>
                <span className="shrink-0 text-[12.5px] text-muted-foreground">Archived {day.format(archivedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid justify-items-center gap-2 rounded-2xl border border-border/80 bg-card px-6 py-12 text-center shadow-(--card-shadow)">
          <span className="grid size-10 place-items-center rounded-xl bg-column text-muted-foreground">
            <ArchiveIcon aria-hidden className="size-5" />
          </span>
          <p className="font-semibold">Archive is empty</p>
          <p className="max-w-sm text-[13px] text-muted-foreground">Pages you archive wait here until someone restores or deletes them.</p>
        </div>
      )}
    </div>
  );
}
