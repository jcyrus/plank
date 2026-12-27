import { boardRole } from "./access";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { savedFilters } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { DUE_FILTERS, inNameOrder, isFiltering, type SavedFilter, UNASSIGNED } from "@/lib/filters";
import { PRIORITIES } from "@/lib/roles";
import { constraintOf, UserError } from "./errors";

const name = z.string().trim().min(1, "Enter a name.").max(40, "Use 40 characters or fewer.");
const MANY = 200;
export const saveFilterInput = z.object({
  boardId: z.uuid(),
  name,
  filters: z
    .object({
      assignees: z.array(z.union([z.uuid(), z.literal(UNASSIGNED)])).max(MANY),
      labels: z.array(z.uuid()).max(MANY),
      priorities: z.array(z.enum(PRIORITIES)).max(PRIORITIES.length),
      due: z.enum(DUE_FILTERS).nullable(),
    })
    .refine(isFiltering, "Choose a filter first."),
});
export const deleteFilterInput = z.object({ boardId: z.uuid(), name });

const MOST = 50;

/** A person's own filters on a board. Nobody else sees them, so viewers can have them too. */
const mine = (ctx: WorkspaceContext, boardId: string) =>
  and(eq(savedFilters.workspaceId, ctx.workspace.id), eq(savedFilters.boardId, boardId), eq(savedFilters.userId, ctx.userId));
const named = (name: string) => eq(sql`lower(${savedFilters.name})`, sql`lower(${name})`);

export async function listSavedFilters(ctx: WorkspaceContext, boardId: string): Promise<SavedFilter[]> {
  const saved = await ctx.db
    .select({ name: savedFilters.name, filters: savedFilters.filters })
    .from(savedFilters)
    .where(mine(ctx, boardId));
  return inNameOrder(saved);
}

/** Replaces the one with the same name, if there is one. */
export async function saveFilter(ctx: WorkspaceContext, { boardId, name, filters }: z.infer<typeof saveFilterInput>): Promise<void> {
  if (!(await boardRole(ctx, boardId))) throw new UserError("Board no longer available.");
  await deleteFilter(ctx, { boardId, name });
  if ((await ctx.db.$count(savedFilters, mine(ctx, boardId))) >= MOST) {
    throw new UserError(`You can save ${MOST} filters on a board. Delete one first.`);
  }
  await ctx.db.insert(savedFilters).values({ workspaceId: ctx.workspace.id, boardId, userId: ctx.userId, name, filters });
}

export async function deleteFilter(ctx: WorkspaceContext, { boardId, name }: z.infer<typeof deleteFilterInput>): Promise<void> {
  await ctx.db.delete(savedFilters).where(and(mine(ctx, boardId), named(name)));
}

export function savedFilterError(error: unknown): unknown {
  switch (constraintOf(error)) {
    case "saved_filters_board_fk":
      return new UserError("That board no longer exists.");
    case "saved_filters_name_unique":
      return new UserError("It was just saved in another window. Refresh to see it.");
    default:
      return error;
  }
}
