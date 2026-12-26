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
  role: WorkspaceRole;
}

export class WorkspaceNotFoundError extends Error {
  constructor() {
    super("Workspace not found");
    this.name = "WorkspaceNotFoundError";
  }
}

export interface TenantDb {
  /** Runs as a signed-in user with no active workspace. Pass null for a signed-out visitor. */
  withUser<T>(userId: string | null, fn: (db: Tx) => Promise<T>): Promise<T>;
  /** Runs as a user inside one workspace. Throws WorkspaceNotFoundError unless they are a member. */
  withWorkspace<T>(userId: string, slug: string, fn: (ctx: WorkspaceContext) => Promise<T>): Promise<T>;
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

  return {
    withUser,
    withWorkspace: (userId, slug, fn) =>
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
        if (!found) throw new WorkspaceNotFoundError();
        const { role, ...workspace } = found;
        await tx.execute(sql`select set_config('app.workspace_id', ${workspace.id}, true)`);
        return fn({ db: tx, userId, workspace, role });
      }),
  };
}
