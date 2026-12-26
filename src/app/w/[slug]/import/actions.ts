"use server";

import type { z } from "zod";
import type { ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import { boardError } from "@/services/boards";
import * as imports from "@/services/imports";
import { taskError } from "@/services/tasks";

export async function startImportAction(slug: string, input: z.input<typeof imports.startImportInput>): Promise<ActionState> {
  return workspaceAction(
    slug,
    imports.startImportInput,
    input,
    async (ctx, parsed) => ({ started: await imports.startImport(ctx, parsed) }),
    boardError,
  );
}

export async function importTasksAction(slug: string, input: z.input<typeof imports.importTasksInput>): Promise<ActionState> {
  return workspaceAction(
    slug,
    imports.importTasksInput,
    input,
    async (ctx, parsed) => ({ imported: await imports.importTasks(ctx, parsed) }),
    taskError,
  );
}

export async function undoImportAction(slug: string, input: z.input<typeof imports.importInput>): Promise<ActionState> {
  return workspaceAction(slug, imports.importInput, input, imports.undoImport, undefined, true);
}
