import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoardScreen } from "@/components/board/board-screen";
import { Markdown } from "@/components/board/markdown";
import { TaskPanel } from "@/components/board/task-panel";
import { requireUser } from "@/lib/auth/session";
import { uploadLimit } from "@/lib/storage";
import { loadWorkspace } from "@/lib/workspace-page";
import { listAttachments } from "@/services/attachments";
import { findBoard, listCards, listColumns, listLabels, listPeople } from "@/services/boards";
import { countUnread } from "@/services/notifications";
import { loadTask } from "@/services/tasks";

type Props = PageProps<"/w/[slug]/b/[key]">;

/** The number in a key such as WEB-42, if it belongs to this board. */
function taskNumber(value: string | string[] | undefined, boardKey: string): number | null {
  const match = typeof value === "string" ? /^([A-Z][A-Z0-9]*)-(\d{1,9})$/i.exec(value) : null;
  return match?.[1]?.toUpperCase() === boardKey ? Number(match[2]) : null;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug, key } = await params;
  const { task } = await searchParams;
  const board = await loadWorkspace(slug, (ctx) => findBoard(ctx, key));
  if (!board) return {};
  const number = taskNumber(task, board.key);
  return { title: number ? `${board.key}-${number}` : board.name };
}

export default async function BoardPage({ params, searchParams }: Props) {
  const { slug, key } = await params;
  const { task: taskKey } = await searchParams;
  const user = await requireUser();
  const data = await loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    if (!board) return null;
    const number = taskNumber(taskKey, board.key);
    const task = number === null ? null : await loadTask(ctx, board.id, number);
    return {
      board,
      columns: await listColumns(ctx, board.id),
      cards: await listCards(ctx, board.id),
      labels: await listLabels(ctx),
      people: await listPeople(ctx),
      task,
      files: task ? await listAttachments(ctx, task.id) : [],
      hasUnread: task ? (await countUnread(ctx, task.id)) > 0 : false,
      canEdit: ctx.role !== "viewer",
      isAdmin: ctx.role === "admin",
    };
  });
  if (!data) notFound();
  const { board, columns, labels, people, canEdit, isAdmin } = data;
  const shared = { slug, columns, labels, people, userId: user.id, canEdit, isAdmin };

  let panel = null;
  if (data.task) {
    const { comments, ...task } = data.task;
    panel = (
      <TaskPanel
        key={task.id}
        {...shared}
        boardKey={board.key}
        task={task}
        files={data.files}
        uploadLimit={uploadLimit()}
        hasUnread={data.hasUnread}
        description={<Markdown id="description">{task.description}</Markdown>}
        comments={comments.map((comment) => ({ ...comment, rendered: <Markdown id={comment.id}>{comment.body}</Markdown> }))}
      />
    );
  }
  return (
    <BoardScreen {...shared} board={board} cards={data.cards} taskMissing={taskKey !== undefined && !data.task}>
      {panel}
    </BoardScreen>
  );
}
