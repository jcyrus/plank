import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx, Workspace, WorkspaceContext } from "@/lib/db/tenant";
import { memberships, users, workspaces } from "@/lib/db/schema";
import { ACCENTS, type WorkspaceRole } from "@/lib/roles";
import { constraintOf, UserError } from "./errors";

const name = z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer.");
const accent = z.enum(ACCENTS, "Choose a colour.");
export const workspaceSettingsInput = z.object({ name, accent });
export const newWorkspaceInput = z.object({
  name,
  accent,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(40, "Use 40 characters or fewer.")
    .regex(/^[a-z0-9](-?[a-z0-9])+$/, "Use at least two letters or numbers, with single hyphens between them."),
});
export const personNameInput = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Use 100 characters or fewer."),
});

export type WorkspaceSummary = Workspace & { role: WorkspaceRole };

export async function listDestinations(db: Tx, userId: string) {
  const memberships = await listWorkspaces(db, userId);
  const guests = await db.execute<Workspace>(sql`select * from app.guest_spaces() order by lower(name), id`);
  return [...memberships, ...guests.rows.map((space) => ({ ...space, role: "guest" as const }))];
}

export function listWorkspaces(db: Tx, userId: string): Promise<WorkspaceSummary[]> {
  return db
    .select({
      id: workspaces.id,
      slug: workspaces.slug,
      name: workspaces.name,
      accent: workspaces.accent,
      role: memberships.role,
    })
    .from(workspaces)
    .innerJoin(memberships, and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId)))
    .orderBy(asc(sql`lower(${workspaces.name})`), asc(workspaces.id));
}

export async function isOperator(db: Tx): Promise<boolean> {
  const { rows } = await db.execute<{ operator: boolean }>(sql`select app.is_operator() as operator`);
  return rows[0]?.operator ?? false;
}

export async function createWorkspace(db: Tx, input: z.infer<typeof newWorkspaceInput>): Promise<void> {
  if (!(await isOperator(db))) throw new UserError("Only the people who run this Plank instance can create workspaces.");
  await db.execute(
    sql`select app.create_workspace(${input.slug}, ${input.name}, ${input.accent}::workspace_accent)`,
  );
}

export function workspaceCreationError(error: unknown): unknown {
  return constraintOf(error) === "workspaces_slug_unique"
    ? new UserError("That address is taken. Choose another.")
    : error;
}

export function requireAdmin({ role }: WorkspaceContext): void {
  if (role !== "admin") throw new UserError("Only workspace admins can do that.");
}

export async function updateWorkspace(
  ctx: WorkspaceContext,
  input: z.infer<typeof workspaceSettingsInput>,
): Promise<void> {
  requireAdmin(ctx);
  await ctx.db.update(workspaces).set(input).where(eq(workspaces.id, ctx.workspace.id));
}

export async function setOwnName(db: Tx, userId: string, input: z.infer<typeof personNameInput>): Promise<void> {
  await db.update(users).set(input).where(eq(users.id, userId)).returning({ id: users.id });
}
