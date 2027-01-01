"use server";

import { redirect } from "next/navigation";
import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import * as tables from "@/services/page-tables";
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

export async function addColumnAction(slug: string, input: z.input<typeof tables.newColumnInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.newColumnInput, input, tables.addColumn);
}

export async function saveColumnAction(slug: string, input: z.input<typeof tables.saveColumnInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.saveColumnInput, input, tables.saveColumn);
}

export async function moveColumnAction(slug: string, input: z.input<typeof tables.moveColumnInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.moveColumnInput, input, tables.moveColumn);
}

export async function deleteColumnAction(slug: string, input: z.input<typeof tables.columnInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.columnInput, input, tables.deleteColumn);
}

export async function addRowAction(slug: string, input: z.input<typeof tables.newRowInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.newRowInput, input, async (ctx, parsed) => ({ row: await tables.addRow(ctx, parsed) }));
}

export async function moveRowAction(slug: string, input: z.input<typeof tables.moveRowInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.moveRowInput, input, tables.moveRow);
}

export async function deleteRowAction(slug: string, input: z.input<typeof tables.rowInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.rowInput, input, tables.deleteRow);
}

export async function setCellAction(slug: string, input: z.input<typeof tables.cellInput>): Promise<ActionState> {
  return workspaceAction(slug, tables.cellInput, input, tables.setCell);
}
