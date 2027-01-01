import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { tasks, taskPrompts as prompts, users } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { requireEditor } from "./access";
import { UserError } from "./errors";

export const promptText = z.string().trim().min(1).max(16000).refine(value => !value.includes("\0"));
export const promptInput = z.object({
  taskId: z.uuid(),
  version: z.int().nonnegative(),
  action: z.enum(["generate", "edit", "remove"]),
  content: promptText.optional(),
});

function match(ctx: WorkspaceContext, id: string) {
  return and(eq(prompts.workspaceId, ctx.workspace.id), eq(prompts.taskId, id));
}

export async function readPrompt(ctx: WorkspaceContext, task: { id: string; title: string; descriptionVersion: number }) {
  const [row] = await ctx.db.select({
    content: prompts.content, version: prompts.version, source: prompts.source,
    title: prompts.title, descriptionVersion: prompts.descriptionVersion,
    author: users.name, updatedAt: prompts.updatedAt,
  }).from(prompts).leftJoin(users, eq(users.id, prompts.updatedBy)).where(match(ctx, task.id));
  return {
    version: row?.version ?? 0,
    saved: row?.content ? {
      content: row.content, source: row.source, author: row.author, updatedAt: row.updatedAt,
      stale: row.title !== task.title || row.descriptionVersion !== task.descriptionVersion,
    } : null,
  };
}

export type PromptState = Awaited<ReturnType<typeof readPrompt>>;

async function lock(ctx: WorkspaceContext, taskId: string, version: number, lease?: string) {
  if (ctx.role === "guest") throw new UserError("Agent prompts are unavailable.");
  await requireEditor(ctx, sql`app.task_role(${taskId})`);
  // Lock the parent even on the first generation, when no prompt row exists.
  const [task] = await ctx.db.select().from(tasks)
    .where(and(eq(tasks.workspaceId, ctx.workspace.id), eq(tasks.id, taskId))).for("update");
  if (!task || task.archivedAt) throw new UserError("This task is unavailable or archived.");
  const [row] = await ctx.db.select().from(prompts).where(match(ctx, taskId));
  if ((row?.version ?? 0) !== version || (lease && row?.lease !== lease))
    throw new UserError("The prompt changed. Refresh the task and try again.");
  if (!lease && row?.leaseUntil && row.leaseUntil > new Date())
    throw new UserError("Someone is generating a prompt. Refresh the task shortly.");
  return { task, row };
}

export async function claimPrompt(ctx: WorkspaceContext, taskId: string, version: number) {
  const { task } = await lock(ctx, taskId, version);
  const claim = { lease: crypto.randomUUID(), leaseUntil: new Date(Date.now() + 120000) };
  await ctx.db.insert(prompts).values({ workspaceId: ctx.workspace.id, taskId, ...claim })
    .onConflictDoUpdate({ target: [prompts.workspaceId, prompts.taskId], set: claim });
  return { task, lease: claim.lease };
}

export async function releasePrompt(ctx: WorkspaceContext, taskId: string, lease: string) {
  await ctx.db.update(prompts).set({ lease: null, leaseUntil: null })
    .where(and(match(ctx, taskId), eq(prompts.lease, lease)));
}

export async function savePrompt(ctx: WorkspaceContext, taskId: string, version: number,
  change: { source: "manual" | "mcp" | "plank_ai"; content: string | null;
    lease?: string; snapshot?: { title: string; descriptionVersion: number } }) {
  const { task, row } = await lock(ctx, taskId, version, change.lease);
  if (change.snapshot && (change.snapshot.title !== task.title || change.snapshot.descriptionVersion !== task.descriptionVersion))
    throw new UserError("The task changed. Read it again before saving a prompt.");
  if (change.source === "manual" && !row?.content) throw new UserError("No saved prompt to change.");
  const content = change.content === null ? null : promptText.parse(change.content);
  const values = {
    version: version + 1, content, source: content ? change.source : null,
    title: content ? task.title : null, descriptionVersion: content ? task.descriptionVersion : null,
    updatedBy: ctx.userId, updatedAt: new Date(), lease: null, leaseUntil: null,
    ...(!row?.content && { createdBy: ctx.userId, createdAt: new Date() }),
  };
  await ctx.db.insert(prompts).values({ workspaceId: ctx.workspace.id, taskId, ...values })
    .onConflictDoUpdate({ target: [prompts.workspaceId, prompts.taskId], set: values });
  return version + 1;
}
