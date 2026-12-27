import { ArchiveIcon, ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadWorkspace } from "@/lib/workspace-page";
import { findBoard, listCards } from "@/services/boards";

export const metadata: Metadata = { title: "Archived tasks" };

export default async function ArchivePage({ params }: PageProps<"/w/[slug]/b/[key]/archive">) {
  const { slug, key } = await params;
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    return board && { board, cards: await listCards(ctx, board.id, true) };
  });
  if (!data) notFound();
  const { board, cards } = data;
  const href = `/w/${slug}/b/${board.key}`;
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-5">
      <div className="grid gap-1.5">
        <Link
          href={href}
          className="inline-flex items-center gap-1 justify-self-start rounded-full px-2 py-0.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-3.5" />
          {board.name}
        </Link>
        <h1>Archived tasks</h1>
      </div>
      {cards.length ? (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
          {cards.map((card) => (
            <li key={card.id}>
              <Link
                href={`${href}?task=${board.key}-${card.number}`}
                className="flex items-center gap-3 px-4 py-3 -outline-offset-2 transition-colors duration-150 hover:bg-foreground/[0.03] focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="w-[4.75rem] shrink-0 font-mono text-[11.5px] font-medium text-muted-foreground tabular-nums">
                  {board.key}-{card.number}
                </span>
                <span className="min-w-0 truncate text-[13.5px] font-medium">{card.title}</span>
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
          <p className="max-w-sm text-[13px] text-muted-foreground">
            Nothing is archived. Archive a task from its panel to clear it off the board.
          </p>
        </div>
      )}
    </div>
  );
}
