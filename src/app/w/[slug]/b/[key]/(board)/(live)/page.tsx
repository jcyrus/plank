import { mediaType } from "@/lib/media";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Markdown } from "@/components/board/markdown";
import { TaskSheet } from "@/components/board/task-sheet";
import { uploadLimit } from "@/lib/storage";
import { loadWorkspace } from "@/lib/workspace-page";
import { listAttachments } from "@/services/attachments";
import { findBoard } from "@/services/boards";
import { countUnread } from "@/services/notifications";
import { aiService } from "@/lib/ai";
import { chatReadsContent } from "@/services/ai-usage";
import { readPrompt } from "@/services/task-prompts";
import { loadTask } from "@/services/tasks";

type Props = PageProps<"/w/[slug]/b/[key]">;

/** The number in a key such as WEB-42, if it belongs to this board. */
function taskNumber(value: string | undefined, boardKey: string): number | null {
  const match = value === undefined ? null : /^([A-Z][A-Z0-9]*)-(\d{1,9})$/i.exec(value);
  return match?.[1]?.toUpperCase() === boardKey ? Number(match[2]) : null;
}

/** Only the open task. The layout holds the board, so opening a task does not load it again. */
const loadPage = cache((slug: string, key: string, taskKey: string | undefined) =>
  loadWorkspace(slug, async (ctx) => {
    const board = await findBoard(ctx, key);
    if (!board) return null;
    const number = taskNumber(taskKey, board.key);
    const task = number === null ? null : await loadTask(ctx, board.id, number);
    return {
      board,
      task,
      prompt: task && ctx.role !== "guest" ? {
        ...await readPrompt(ctx, task), canGenerate: !!aiService() && await chatReadsContent(ctx),
      } : null,
      files: task ? await listAttachments(ctx, task.id) : [],
      hasUnread: task ? (await countUnread(ctx, task.id)) > 0 : false,
    };
  }),
);

async function read({ params, searchParams }: Props) {
  const { slug, key } = await params;
  const { task } = await searchParams;
  const taskKey = typeof task === "string" ? task : undefined;
  return { data: await loadPage(slug, key, taskKey), asked: task !== undefined };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { data } = await read(props);
  if (!data) return {};
  return { title: data.task ? `${data.board.key}-${data.task.number}` : data.board.name };
}

export default async function TaskPage(props: Props) {
  const { data, asked } = await read(props);
  if (!data) notFound();
  if (!data.task) return <TaskSheet detail={null} missing={asked} />;
  const { comments, ...task } = data.task;
  return (
    <TaskSheet
      missing={false}
      detail={{
        task,
        prompt: data.prompt,
        files: data.files,
        uploadLimit: uploadLimit(),
        hasUnread: data.hasUnread,
        rendered: <Markdown id="description" images={uploadLimit() ? data.files.filter(f => mediaType(f.name)?.startsWith("image/")).map(f => f.id) : []}>{task.description}</Markdown>,
        comments: comments.map((comment) => ({
          ...comment,
          rendered: <Markdown id={comment.id}>{comment.body}</Markdown>,
        })),
      }}
    />
  );
}
