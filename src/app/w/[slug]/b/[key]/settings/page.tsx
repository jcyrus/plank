import { loadChatOffer } from "@/lib/chat-page";
import { SettingsTabs } from "@/components/common/settings-tabs";
import { eq, and } from "drizzle-orm";
import { boardMemberships as grants } from "@/lib/db/schema";
import { boardRole } from "@/services/access";
import { Guests, InviteForm, PendingInvitations } from "../../../members/invitations";
import { listGuests, listInvitations, listMembers } from "@/services/members";
import { Access, Columns } from "./management";
import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BoardMemoryEditor } from "@/components/board/board-memory-editor";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { loadWorkspace } from "@/lib/workspace-page";
import { findBoard, listBoards, listColumns } from "@/services/boards";
import { loadBoardMemory } from "@/services/board-memory";
import { renameBoardAction } from "../../actions";
import { DeleteBoard, MoveBoard } from "./controls";

export const metadata: Metadata = { title: "Board settings" };

export default async function BoardSettingsPage({ params }: PageProps<"/w/[slug]/b/[key]/settings">) {
  const { slug, key } = await params;
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    if (!board || (await boardRole(ctx, board.id)) !== "admin") return null;
    const roles = await ctx.db
      .select()
      .from(grants)
      .where(and(eq(grants.workspaceId, ctx.workspace.id), eq(grants.boardId, board.id)));
    const overrides = new Map(roles.map((row) => [row.userId, row.role]));
    const members = (await listMembers(ctx)).map((m) => ({
      ...m,
      override: overrides.get(m.id),
      self: m.id === ctx.userId,
    }));
    return {
      board,
      members,
      guests: ctx.role === "admin" ? await listGuests(ctx, board.id) : [],
      pending: ctx.role === "admin" ? await listInvitations(ctx, { boardId: board.id }) : [],
      admin: ctx.role === "admin",
      columns: await listColumns(ctx, board.id),
      offer: await loadChatOffer(ctx),
      boardMemory: await loadBoardMemory(ctx, board.id),
      order: (await listBoards(ctx)).map((b) => b.id),
    };
  });
  if (!data) notFound();
  const { board, order } = data;
  const index = order.indexOf(board.id);
  return (
    <SettingsTabs
      title="Board settings"
      back={(
        <Link
          href={`/w/${slug}/b/${board.key}`}
          className="inline-flex items-center gap-1 justify-self-start rounded-full px-2 py-0.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-3.5" />
          {board.name}
        </Link>
      )}
      sections={[
        { id: "general", name: "General", content: (
          <>
            <section className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
              <div>
                <h2>General</h2>
                <p className="text-xs text-muted-foreground">Board key · {board.key} · Fixed for existing task links</p>
              </div>
              <ActionForm action={renameBoardAction.bind(null, slug)} submit="Save changes">
                <input type="hidden" name="boardId" value={board.id} />
                <Field label="Board name" htmlFor="name">
                  <Input id="name" name="name" required maxLength={80} defaultValue={board.name} />
                </Field>
              </ActionForm>
            </section>
            {data.admin && order.length > 1 && (
              <MoveBoard slug={slug} boardId={board.id} isFirst={index === 0} isLast={index === order.length - 1} />
            )}
          </>
        ) },
        { id: "access", name: "Access", content: (
          <>
            {data.admin && <>
              <InviteForm slug={slug} boardId={board.id} />
              {data.pending.length > 0 && <PendingInvitations slug={slug} invitations={data.pending} />}
              <Guests slug={slug} boardId={board.id} guests={data.guests} />
            </>}
            <Access slug={slug} board={board} members={data.members} admin={data.admin} />
          </>
        ) },
        { id: "columns", name: "Columns", content: <Columns slug={slug} boardId={board.id} columns={data.columns} /> },
        {
          id: "memory",
          name: "Memory",
          content: (
            <section className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
              <BoardMemoryEditor offer={data.offer} slug={slug} boardId={board.id} initial={data.boardMemory} />
            </section>
          ),
        },
        ...(data.admin ? [{ id: "advanced", name: "Advanced", content: <DeleteBoard slug={slug} board={board} /> }] : []),
      ]}
    />
  );
}
