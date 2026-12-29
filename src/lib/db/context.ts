import { and, DrizzleQueryError, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { DatabaseError, type Pool } from "pg";
import type { WorkspaceRole } from "../roles";
import * as schema from "./schema";

const connect = (pool: Pool) => drizzle(pool, { schema });
export type Tx = Parameters<Parameters<ReturnType<typeof connect>["transaction"]>[0]>[0];

export type Workspace = Pick<typeof schema.workspaces.$inferSelect, "id" | "slug" | "name" | "accent">;
export interface WorkspaceContext {
  db: Tx;
  userId: string;
  workspace: Workspace;
  role: WorkspaceRole | "guest";
}

export class WorkspaceNotFoundError extends Error {
  constructor() {
    super("Workspace not found");
    this.name = "WorkspaceNotFoundError";
  }
}

/** An outside assistant asked for a workspace it may not use, or asked too often. */
export class AssistantRefusedError extends Error {
  constructor(readonly tooMany: boolean) {
    super(tooMany ? "Too many requests" : "Assistant has no access");
    this.name = "AssistantRefusedError";
  }
}

export interface TenantDb {
  /** Runs as a signed-in user with no active workspace. Pass null for a signed-out visitor. */
  withUser<T>(userId: string | null, fn: (db: Tx) => Promise<T>): Promise<T>;
  /** Runs as a user inside one workspace. Throws WorkspaceNotFoundError unless they are a member or guest. */
  withWorkspace<T>(userId: string, slug: string, fn: (ctx: WorkspaceContext) => Promise<T>): Promise<T>;
  /**
   * The same, for someone's outside assistant. Throws AssistantRefusedError unless they still let it use
   * this workspace, and the workspace still allows assistants.
   */
  withAssistant<T>(
    assistant: { userId: string; clientId: string },
    slug: string,
    writing: boolean,
    fn: (ctx: WorkspaceContext, writeScopes: string[]) => Promise<T>,
  ): Promise<T>;
}

/** Drizzle and Postgres errors quote row values such as email addresses; keep those out of logs. */
export function withoutQueryValues(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  if (!(error.cause instanceof DatabaseError)) return new Error("Database query failed");
  error.cause.detail = undefined;
  error.cause.where = undefined;
  return error.cause;
}

export function createTenantDb(pool: Pool): TenantDb {
  const db = connect(pool);

  const withUser: TenantDb["withUser"] = (userId, fn) =>
    db
      .transaction(async (tx) => {
        // `true` makes these transaction-local, so they cannot leak through a pooled connection.
        await tx.execute(
          sql`select set_config('app.user_id', ${userId ?? ""}, true), set_config('app.workspace_id', '', true)`,
        );
        return fn(tx);
      })
      .catch((error: unknown) => {
        throw withoutQueryValues(error);
      });

  const withWorkspace: TenantDb["withWorkspace"] = (userId, slug, fn) =>
    withUser(userId, async (tx) => {
      const { workspaces, memberships } = schema;
      const [found] = await tx
        .select({
          id: workspaces.id,
          slug: workspaces.slug,
          name: workspaces.name,
          accent: workspaces.accent,
          role: memberships.role,
        })
        .from(workspaces)
        .innerJoin(memberships, and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId)))
        .where(eq(workspaces.slug, slug));
      if (!found) {
        const { rows } = await tx.execute<Workspace>(sql`select * from app.guest_spaces() where slug = ${slug}`);
        const workspace = rows[0];
        if (!workspace) throw new WorkspaceNotFoundError();
        await tx.execute(sql`select set_config('app.workspace_id', ${workspace.id}, true)`);
        return fn({ db: tx, userId, workspace, role: "guest" });
      }
      const { role, ...workspace } = found;
      await tx.execute(sql`select set_config('app.workspace_id', ${workspace.id}, true)`);
      return fn({ db: tx, userId, workspace, role });
    });

  return {
    withUser,
    withWorkspace,
    withAssistant: async ({ userId, clientId }, slug, writing, fn) => {
      // Counted separately, so that requests which fail count too.
      const within = await withUser(userId, async (tx) => {
        const { rows } = await tx.execute<{ within: boolean | null }>(
          sql`select app.count_assistant_call(${clientId}, ${slug}, ${writing}) as within`,
        );
        return rows[0]?.within ?? null;
      });
      if (!within) throw new AssistantRefusedError(within === false);
      return withWorkspace(userId, slug, async (ctx) => {
        if (ctx.role === "guest") throw new AssistantRefusedError(false);
        const { workspaces, assistantGrants: g } = schema;
        const [grant] = await ctx.db
          .select({ writeScopes: g.writeScopes })
          .from(g)
          .innerJoin(workspaces, and(eq(workspaces.id, g.workspaceId), workspaces.assistantsAllowed))
          .where(and(eq(g.workspaceId, ctx.workspace.id), eq(g.userId, userId), eq(g.clientId, clientId)));
        if (!grant) throw new AssistantRefusedError(false);
        return fn(ctx, grant.writeScopes);
      });
    },
  };
}
