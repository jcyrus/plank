import "server-only";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { type ActionState, runAction } from "./action";
import { requireUser } from "./auth/session";
import { deliverSoon } from "./maintenance";
import { withWorkspace, type WorkspaceContext } from "./db/tenant";

/**
 * Runs one change inside the workspace named by the URL, then refreshes its pages. Membership is
 * checked on every call, and the change commits only if `run` succeeds.
 */
export async function workspaceAction<S extends z.ZodType>(
  slug: string,
  schema: S,
  input: unknown,
  run: (ctx: WorkspaceContext, input: z.output<S>) => Promise<ActionState | void>,
  translate?: (error: unknown) => unknown,
  /** Set when the change may have queued email or file deletions. */
  delivers = false,
): Promise<ActionState> {
  const user = await requireUser();
  return runAction(
    schema,
    input,
    async (parsed) => {
      const result = await withWorkspace(user.id, slug, (ctx) => run(ctx, parsed));
      if (delivers) deliverSoon();
      revalidatePath("/w/[slug]", "layout");
      return result ?? {};
    },
    translate,
  );
}
