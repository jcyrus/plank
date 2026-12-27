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
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-1">
        <Link href={href} className="justify-self-start text-muted-foreground underline-offset-4 hover:underline">
          {board.name}
        </Link>
        <h1>Archived tasks</h1>
      </div>
      {cards.length ? (
        <ul className="divide-y border-y">
          {cards.map((card) => (
            <li key={card.id}>
              <Link href={`${href}?task=${board.key}-${card.number}`} className="flex gap-3 px-2 py-2 -outline-offset-2 transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                <span className="w-16 shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">
                  {board.key}-{card.number}
                </span>
                <span className="min-w-0 truncate">{card.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing is archived. Archive a task from its panel to clear it off the board.</p>
      )}
    </div>
  );
}
