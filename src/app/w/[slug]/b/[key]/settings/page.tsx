import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { loadWorkspace } from "@/lib/workspace-page";
import { findBoard, listBoards } from "@/services/boards";
import { renameBoardAction } from "../../actions";
import { DeleteBoard, MoveBoard } from "./controls";

export const metadata: Metadata = { title: "Board settings" };

export default async function BoardSettingsPage({ params }: PageProps<"/w/[slug]/b/[key]/settings">) {
  const { slug, key } = await params;
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = ctx.role === "admin" ? await findBoard(ctx, key) : null;
    return board && { board, order: (await listBoards(ctx)).map(({ id }) => id) };
  });
  if (!data) notFound();
  const { board, order } = data;
  const index = order.indexOf(board.id);
  return (
    <div className="grid max-w-xl gap-6">
      <div className="grid gap-1.5">
        <Link
          href={`/w/${slug}/b/${board.key}`}
          className="inline-flex items-center gap-1 justify-self-start rounded-full px-2 py-0.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-3.5" />
          {board.name}
        </Link>
        <h1>Board settings</h1>
      </div>
      <section className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
        <h2>General</h2>
        <ActionForm action={renameBoardAction.bind(null, slug)} submit="Save changes">
          <input type="hidden" name="boardId" value={board.id} />
          <Field label="Board name" htmlFor="name">
            <Input id="name" name="name" required maxLength={80} defaultValue={board.name} />
          </Field>
        </ActionForm>
      </section>
      {order.length > 1 && (
        <MoveBoard slug={slug} boardId={board.id} isFirst={index === 0} isLast={index === order.length - 1} />
      )}
      <DeleteBoard slug={slug} board={board} />
    </div>
  );
}
