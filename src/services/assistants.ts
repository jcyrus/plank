import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { assistantGrants, memberships, workspaces } from "@/lib/db/schema";
import type { Tx, WorkspaceContext } from "@/lib/db/tenant";
import type { WorkspaceRole } from "@/lib/roles";
import { UserError } from "./errors";
import { requireAdmin } from "./workspaces";

/*
 * Outside assistants, such as Claude, that people connect to Plank. What they can then do is in
 * assistant-tools.ts.
 */

const clientId = z.string().min(1).max(2048);
export const allowAssistantsInput = z.object({ on: z.boolean() });
export const assistantInput = z.object({ clientId });
export const useHereInput = z.object({ clientId, on: z.boolean() });
export const connectInput = z.object({
  query: z.string().max(10_000),
  workspaceIds: z.array(z.uuid()).min(1, "Choose at least one workspace.").max(1000),
});

export async function assistantsAllowed({ db, workspace }: WorkspaceContext): Promise<boolean> {
  const [found] = await db.select({ on: workspaces.assistantsAllowed }).from(workspaces).where(eq(workspaces.id, workspace.id));
  return found?.on ?? false;
}

export async function assistantWritesAllowed({ db, workspace }: WorkspaceContext): Promise<boolean> {
  const [row] = await db.select({ enabled: workspaces.assistantWrites }).from(workspaces)
    .where(and(eq(workspaces.id, workspace.id), workspaces.assistantsAllowed));
  return row?.enabled ?? false;
}

export async function allowAssistantWrites(ctx: WorkspaceContext, { on }: z.infer<typeof allowAssistantsInput>): Promise<void> {
  requireAdmin(ctx);
  if (on && !(await assistantsAllowed(ctx))) throw new UserError("Enable outside assistants first.");
  await ctx.db.update(workspaces).set({ assistantWrites: on }).where(eq(workspaces.id, ctx.workspace.id));
}

export async function allowAssistants(ctx: WorkspaceContext, { on }: z.infer<typeof allowAssistantsInput>): Promise<void> {
  requireAdmin(ctx);
  await ctx.db.update(workspaces).set({ assistantsAllowed: on, ...(!on && { assistantWrites: false }) }).where(eq(workspaces.id, ctx.workspace.id));
}

export interface ConnectableWorkspace {
  id: string;
  name: string;
  role: WorkspaceRole;
  /** False until an admin of that workspace allows assistants. */
  allowed: boolean;
  /** Already chosen for this assistant. */
  chosen: boolean;
}

export function listConnectable(db: Tx, userId: string, assistant: string): Promise<ConnectableWorkspace[]> {
  const g = assistantGrants;
  return db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      role: memberships.role,
      allowed: workspaces.assistantsAllowed,
      chosen: sql<boolean>`${g.clientId} is not null`,
    })
    .from(workspaces)
    .innerJoin(memberships, and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId)))
    .leftJoin(g, and(eq(g.workspaceId, workspaces.id), eq(g.userId, userId), eq(g.clientId, assistant)))
    .orderBy(asc(sql`lower(${workspaces.name})`), asc(workspaces.id));
}

/** Lets the assistant use exactly these workspaces, or changes nothing if one of them does not allow it. */
export async function connectAssistant(db: Tx, assistant: string, workspaceIds: string[], scopes: string[]): Promise<void> {
  const ids = sql.join(workspaceIds.map((id) => sql`${id}::uuid`), sql`, `);
  const { rows } = await db.execute<{ granted: number }>(sql`select app.connect_assistant(${assistant}, array[${ids}]::uuid[], ${sql.param(scopes)}::text[]) as granted`);
  if (rows[0]?.granted !== new Set(workspaceIds).size) {
    throw new UserError("One of those workspaces no longer allows assistants. Reload this page and choose again.");
  }
}

/** The workspaces an assistant may use now. */
export function listGranted(db: Tx, userId: string, assistant: string): Promise<{ slug: string; name: string; role: WorkspaceRole }[]> {
  const g = assistantGrants;
  return db
    .select({ slug: workspaces.slug, name: workspaces.name, role: memberships.role })
    .from(g)
    .innerJoin(workspaces, and(eq(workspaces.id, g.workspaceId), workspaces.assistantsAllowed))
    .innerJoin(memberships, and(eq(memberships.workspaceId, g.workspaceId), eq(memberships.userId, g.userId)))
    .where(and(eq(g.userId, userId), eq(g.clientId, assistant)))
    .orderBy(asc(sql`lower(${workspaces.name})`), asc(workspaces.id));
}

export interface Connection {
  clientId: string;
  name: string | null;
  redirectUris: string[];
  lastUsedAt: Date | null;
  workspaces: string[];
  /** Whether it can use the workspace being viewed. */
  here: boolean;
}

/** The assistants this person has connected, in any workspace. */
export async function listConnections({ db }: WorkspaceContext): Promise<Connection[]> {
  const { rows } = await db.execute<{
    client_id: string;
    name: string | null;
    redirect_uris: string[];
    last_used_at: Date | string | null;
    workspaces: string[];
    here: boolean;
  }>(sql`select * from app.my_assistants()`);
  return rows.map((row) => ({
    clientId: row.client_id,
    name: row.name,
    redirectUris: row.redirect_uris,
    lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at),
    workspaces: row.workspaces,
    here: row.here,
  }));
}

/** Adds or removes the workspace being viewed, for an assistant that is already connected. */
export async function setUsedHere(ctx: WorkspaceContext, input: z.infer<typeof useHereInput>): Promise<void> {
  if (ctx.role === "guest") throw new UserError("Assistants are unavailable.");
  const g = assistantGrants;
  if (!input.on) {
    await ctx.db
      .delete(g)
      .where(and(eq(g.workspaceId, ctx.workspace.id), eq(g.userId, ctx.userId), eq(g.clientId, input.clientId)));
    return;
  }
  const { rows } = await ctx.db.execute<{ added: boolean }>(sql`select app.use_assistant_here(${input.clientId}) as added`);
  if (!rows[0]?.added) throw new UserError("That assistant can no longer be used here. Refresh to see the current list.");
}

/** Ends a connection everywhere, at once. */
export async function disconnectAssistant({ db, role }: WorkspaceContext, input: z.infer<typeof assistantInput>): Promise<void> {
  if (role === "guest") throw new UserError("Assistants are unavailable.");
  await db.execute(sql`select app.disconnect_assistant(${input.clientId})`);
}
