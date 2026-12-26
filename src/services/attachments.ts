import { and, asc, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { attachments, users } from "@/lib/db/schema";
import { constraintOf, UserError } from "./errors";

export const startUploadInput = z.object({
  taskId: z.uuid(),
  name: z
    .string()
    // Control and direction characters could disguise a file's real extension.
    .transform((name) => name.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "").trim())
    .pipe(z.string().min(1, "That file has no name.").max(255, "Use a file name of 255 characters or fewer.")),
  size: z.int().positive("That file is empty."),
});
export const attachmentInput = z.object({ attachmentId: z.uuid() });

export interface Attachment {
  id: string;
  name: string;
  size: number;
  uploadedBy: string;
  uploader: string;
  createdAt: Date;
}
/** Unfinished uploads per person and workspace. Abandoned ones clear after a day. */
const MAX_WAITING = 20;
type Run = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => Promise<T>;

const keyFor = ({ workspace }: WorkspaceContext, id: string): string => `${workspace.id}/${id}`;
const thisFile = ({ workspace }: WorkspaceContext, id: string) =>
  and(eq(attachments.workspaceId, workspace.id), eq(attachments.id, id));

export function listAttachments({ db, workspace }: WorkspaceContext, taskId: string): Promise<Attachment[]> {
  return db
    .select({
      id: attachments.id,
      name: attachments.name,
      size: attachments.size,
      uploadedBy: attachments.uploadedBy,
      uploader: sql<string>`coalesce(nullif(${users.name}, ''), 'Former member')`,
      createdAt: attachments.createdAt,
    })
    .from(attachments)
    .leftJoin(users, eq(users.id, attachments.uploadedBy))
    .where(and(eq(attachments.workspaceId, workspace.id), eq(attachments.taskId, taskId), isNotNull(attachments.readyAt)))
    .orderBy(asc(attachments.createdAt), asc(attachments.id));
}

export const formatLimit = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MB`;

/** Records an upload that is about to start and returns where to store it. */
export async function startUpload(
  ctx: WorkspaceContext,
  { taskId, name, size }: z.infer<typeof startUploadInput>,
  limit: number | null,
): Promise<{ id: string; key: string }> {
  if (ctx.role === "viewer") throw new UserError("Viewers can download files but not attach them.");
  if (limit === null) throw new UserError("File attachments are not set up on this Plank.");
  if (size > limit) throw new UserError(`Files can be up to ${formatLimit(limit)}.`);
  const [waiting] = await ctx.db
    .select({ total: count() })
    .from(attachments)
    .where(
      and(eq(attachments.workspaceId, ctx.workspace.id), eq(attachments.uploadedBy, ctx.userId), isNull(attachments.readyAt)),
    );
  if (waiting!.total >= MAX_WAITING) throw new UserError("Too many of your uploads are unfinished. Try again tomorrow.");
  // Written out because plank_app may insert only these columns.
  const { rows } = await ctx.db.execute<{ id: string }>(sql`
    insert into attachments (workspace_id, task_id, uploaded_by, name, size)
    values (${ctx.workspace.id}, ${taskId}, ${ctx.userId}, ${name}, ${size})
    returning id`);
  const id = rows[0]!.id;
  return { id, key: keyFor(ctx, id) };
}

/**
 * Checks what storage received before anyone else can see the file. The network call stays outside the
 * transactions, so a slow storage service cannot hold a database connection.
 */
export async function finishUpload(
  run: Run,
  id: string,
  storedSize: (key: string) => Promise<number | null>,
): Promise<void> {
  const pending = await run(async (ctx) => {
    const [row] = await ctx.db
      .select({ size: attachments.size })
      .from(attachments)
      .where(and(thisFile(ctx, id), eq(attachments.uploadedBy, ctx.userId), isNull(attachments.readyAt)));
    return row && { size: row.size, key: keyFor(ctx, id) };
  });
  if (!pending) throw new UserError("That upload is no longer waiting. Attach the file again.");
  const size = await storedSize(pending.key);
  if (size !== pending.size) {
    await run((ctx) => ctx.db.delete(attachments).where(thisFile(ctx, id)));
    throw new UserError("The file did not arrive in full. Attach it again.");
  }
  const updated = await run((ctx) =>
    ctx.db.update(attachments).set({ readyAt: new Date() }).where(thisFile(ctx, id)).returning({ id: attachments.id }),
  );
  if (!updated.length) throw new UserError("That task or file was deleted during the upload.");
}

/** Null unless the file is ready and in this workspace. */
export async function findAttachment(ctx: WorkspaceContext, id: string): Promise<{ key: string; name: string } | null> {
  const [file] = await ctx.db
    .select({ name: attachments.name })
    .from(attachments)
    .where(and(thisFile(ctx, id), isNotNull(attachments.readyAt)));
  return file ? { key: keyFor(ctx, id), name: file.name } : null;
}

/** A trigger queues the stored file for deletion. */
export async function deleteAttachment(ctx: WorkspaceContext, input: z.infer<typeof attachmentInput>): Promise<void> {
  const removed = await ctx.db
    .delete(attachments)
    .where(
      and(
        thisFile(ctx, input.attachmentId),
        ctx.role === "admin" ? undefined : eq(attachments.uploadedBy, ctx.userId),
      ),
    )
    .returning({ id: attachments.id });
  if (!removed.length) throw new UserError("That file is already gone, or is not yours to delete.");
}

export const attachmentError = (error: unknown): unknown =>
  constraintOf(error) === "attachments_task_fk"
    ? new UserError("That task no longer exists. Refresh to see the current board.")
    : error;
