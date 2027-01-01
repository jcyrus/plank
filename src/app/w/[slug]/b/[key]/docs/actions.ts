"use server";

import { redirect } from "next/navigation";
import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import * as pages from "@/services/pages";

/* As in the board's actions: everything here comes from the browser, and the services check roles. */

export async function createPageAction(slug: string, input: z.input<typeof pages.newPageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.newPageInput, input, async (ctx, parsed) => ({ page: await pages.createPage(ctx, parsed) }));
}

export async function savePageAction(slug: string, input: z.input<typeof pages.savePageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.savePageInput, input, async (ctx, parsed) => ({ conflict: !(await pages.savePage(ctx, parsed)) }));
}

export async function renamePageAction(slug: string, input: z.input<typeof pages.renamePageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.renamePageInput, input, pages.renamePage);
}

export async function sharePageAction(slug: string, input: z.input<typeof pages.sharePageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.sharePageInput, input, pages.sharePage);
}

export async function movePageAction(slug: string, input: z.input<typeof pages.movePageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.movePageInput, input, pages.movePage);
}

export async function archivePageAction(slug: string, input: z.input<typeof pages.pageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.pageInput, input, pages.archivePage);
}

export async function restorePageAction(slug: string, input: z.input<typeof pages.pageInput>): Promise<ActionState> {
  return workspaceAction(slug, pages.pageInput, input, pages.restorePage);
}

/** Leaves from here, because the page it was called on no longer exists. */
export async function deletePageAction(slug: string, key: string, _: ActionState, form: FormData): Promise<ActionState> {
  const state = await workspaceAction(slug, pages.pageInput, Object.fromEntries(form), pages.deletePage);
  if (!state.error) redirect(`/w/${encodeURIComponent(slug)}/b/${encodeURIComponent(key)}/docs/archive`);
  return state;
}
