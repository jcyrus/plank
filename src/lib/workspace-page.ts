import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "./auth/session";
import { withWorkspace, type WorkspaceContext, WorkspaceNotFoundError } from "./db/tenant";

/** Loads page data inside a workspace; people without access get the same 404 as a missing workspace. */
export async function loadWorkspace<T>(slug: string, load: (ctx: WorkspaceContext) => Promise<T>): Promise<T> {
  const user = await requireUser();
  try {
    return await withWorkspace(user.id, slug, load);
  } catch (error) {
    if (error instanceof WorkspaceNotFoundError) notFound();
    throw error;
  }
}
