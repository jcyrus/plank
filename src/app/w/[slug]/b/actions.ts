"use server";

import { promptInput, savePrompt } from "@/services/task-prompts";
import { generatePrompt } from "@/services/generate-prompt";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withWorkspace } from "@/lib/db/tenant";
import { publishImages, verifyImages } from "@/services/attachments";
import { revalidatePath } from "next/cache";
import { deliverSoon } from "@/lib/maintenance";
import { runAction, type ActionState } from "@/lib/action";
import { workspaceAction } from "@/lib/workspace-action";
import * as boards from "@/services/boards";
import * as boardMemory from "@/services/board-memory";
import * as saved from "@/services/saved-filters";
import * as taskEdits from "@/services/task-edits";
import * as tasks from "@/services/tasks";

/*
 * Every argument here comes from the browser. workspaceAction validates it, checks membership and
 * sets the RLS context; the services check roles.
 */

export async function createBoardAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  let key = "";
  const state = await workspaceAction(
    slug,
    boards.newBoardInput,
    Object.fromEntries(form),
    async (ctx, input) => {
      await boards.createBoard(ctx, input);
      key = input.key;
    },
    boards.boardError,
  );
  if (key && !state.error) redirect(`/w/${encodeURIComponent(slug)}/b/${key}`);
  return state;
}

export async function renameBoardAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return workspaceAction(slug, boards.renameBoardInput, Object.fromEntries(form), async (ctx, input) => {
    await boards.renameBoard(ctx, input);
    return { success: "Changes saved." };
  });
}

export async function moveBoardAction(slug: string, input: z.input<typeof boards.moveBoardInput>): Promise<ActionState> {
  return workspaceAction(slug, boards.moveBoardInput, input, boards.moveBoard);
}

export async function deleteBoardAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const state = await workspaceAction(
    slug,
    boards.deleteBoardInput,
    Object.fromEntries(form),
    boards.deleteBoard,
    undefined,
    true,
  );
  if (!state.error) redirect(`/w/${encodeURIComponent(slug)}`);
  return state;
}

export async function createColumnAction(
  slug: string,
  input: z.input<typeof boards.newColumnInput>,
): Promise<ActionState> {
  return workspaceAction(slug, boards.newColumnInput, input, boards.createColumn, boards.boardError);
}

export async function renameColumnAction(
  slug: string,
  input: z.input<typeof boards.renameColumnInput>,
): Promise<ActionState> {
  return workspaceAction(slug, boards.renameColumnInput, input, boards.renameColumn);
}

export async function moveColumnAction(
  slug: string,
  input: z.input<typeof boards.moveColumnInput>,
): Promise<ActionState> {
  return workspaceAction(slug, boards.moveColumnInput, input, boards.moveColumn);
}

export async function deleteColumnAction(
  slug: string,
  input: z.input<typeof boards.deleteColumnInput>,
): Promise<ActionState> {
  return workspaceAction(slug, boards.deleteColumnInput, input, boards.deleteColumn, boards.boardError);
}

export async function createLabelAction(slug: string, input: z.input<typeof boards.labelInput>): Promise<ActionState> {
  return workspaceAction(slug, boards.labelInput, input, boards.createLabel, boards.boardError);
}

export async function editLabelAction(slug: string, input: z.input<typeof boards.editLabelInput>): Promise<ActionState> {
  return workspaceAction(slug, boards.editLabelInput, input, boards.editLabel, boards.boardError);
}

export async function deleteLabelAction(
  slug: string,
  input: z.input<typeof boards.deleteLabelInput>,
): Promise<ActionState> {
  return workspaceAction(slug, boards.deleteLabelInput, input, boards.deleteLabel);
}

export async function saveFilterAction(slug: string, input: z.input<typeof saved.saveFilterInput>): Promise<ActionState> {
  return workspaceAction(slug, saved.saveFilterInput, input, saved.saveFilter, saved.savedFilterError);
}

export async function deleteFilterAction(slug: string, input: z.input<typeof saved.deleteFilterInput>): Promise<ActionState> {
  return workspaceAction(slug, saved.deleteFilterInput, input, saved.deleteFilter);
}

export async function createTaskAction(slug: string, input: z.input<typeof tasks.newTaskInput>): Promise<ActionState> {
  return workspaceAction(
    slug,
    tasks.newTaskInput,
    input,
    async (ctx, parsed) => ({ success: `${(await tasks.createTask(ctx, parsed)).key} added.` }),
    tasks.taskError,
  );
}

export async function moveTaskAction(slug: string, input: z.input<typeof tasks.moveTaskInput>): Promise<ActionState> {
  return workspaceAction(slug, tasks.moveTaskInput, input, tasks.moveTask, tasks.taskError);
}

export async function editTaskAction(slug: string, input: z.input<typeof tasks.editTaskInput>): Promise<ActionState> {
  return workspaceAction(slug, tasks.editTaskInput, input, tasks.editTask, tasks.taskError);
}

export async function editTasksAction(slug: string, input: z.input<typeof taskEdits.editTasksInput>): Promise<ActionState> {
  return workspaceAction(
    slug,
    taskEdits.editTasksInput,
    input,
    async (ctx, parsed) => {
      const skipped = await taskEdits.editTasks(ctx, parsed);
      if (!skipped) return;
      return { success: `Undone, except for ${skipped === 1 ? "1 task" : `${skipped} tasks`} changed or deleted since.` };
    },
    tasks.taskError,
    true,
  );
}

const descriptionEdit = tasks.editDescriptionInput.extend({ images: z.array(z.uuid()).max(20).default([]) });

export async function editDescriptionAction(slug: string, input: z.input<typeof descriptionEdit>): Promise<ActionState> {
  const user = await requireUser();
  return runAction(descriptionEdit, input, async (parsed) => {
    const { taskId, images } = parsed;
    if (images.length) await verifyImages((fn) => withWorkspace(user.id, slug, fn), taskId, images);
    const result = await withWorkspace(user.id, slug, async (ctx) => {
      if (!(await tasks.editDescription(ctx, parsed))) return { conflict: true };
      if (images.length) await publishImages(ctx, taskId, images);
      return {};
    });
    deliverSoon();
    revalidatePath("/w/[slug]", "layout");
    return result;
  });
}

export async function assignAction(slug: string, input: z.input<typeof tasks.assignInput>): Promise<ActionState> {
  return workspaceAction(slug, tasks.assignInput, input, tasks.assign, tasks.taskError, true);
}

export async function setLabelAction(slug: string, input: z.input<typeof tasks.setLabelInput>): Promise<ActionState> {
  return workspaceAction(slug, tasks.setLabelInput, input, tasks.setLabel, tasks.taskError);
}

export async function archiveTaskAction(slug: string, input: z.input<typeof tasks.taskInput>): Promise<ActionState> {
  return workspaceAction(slug, tasks.taskInput, input, tasks.archiveTask);
}

export async function restoreTaskAction(
  slug: string,
  input: z.input<typeof tasks.restoreTaskInput>,
): Promise<ActionState> {
  return workspaceAction(slug, tasks.restoreTaskInput, input, tasks.restoreTask);
}

export async function deleteTaskAction(slug: string, input: z.input<typeof tasks.taskInput>): Promise<ActionState> {
  return workspaceAction(slug, tasks.taskInput, input, tasks.deleteTask, undefined, true);
}

export async function addCommentAction(
  slug: string,
  input: z.input<typeof tasks.newCommentInput>,
): Promise<ActionState> {
  return workspaceAction(slug, tasks.newCommentInput, input, tasks.addComment, tasks.taskError, true);
}

export async function editCommentAction(
  slug: string,
  input: z.input<typeof tasks.editCommentInput>,
): Promise<ActionState> {
  return workspaceAction(slug, tasks.editCommentInput, input, tasks.editComment, undefined, true);
}

export async function deleteCommentAction(
  slug: string,
  input: z.input<typeof tasks.deleteCommentInput>,
): Promise<ActionState> {
  return workspaceAction(slug, tasks.deleteCommentInput, input, tasks.deleteComment);
}

import * as access from "@/services/access";
export async function setVisibilityAction(slug: string, input: z.input<typeof access.visibilityInput>) {
  return workspaceAction(slug, access.visibilityInput, input, access.setVisibility);
}
export async function setBoardMemberAction(slug: string, input: z.input<typeof access.boardMemberInput>) {
  return workspaceAction(slug, access.boardMemberInput, input, access.setBoardMember);
}

import { improveMemory } from "@/services/improve-memory";

export async function improveMemoryAction(slug:string,input:z.input<typeof boardMemory.saveBoardMemoryInput>){
  const user=await requireUser();
  return runAction(boardMemory.saveBoardMemoryInput.refine(data=>!!data.content.trim()),input,async ({boardId,content})=>({
    proposal:await improveMemory(user.id,slug,boardId,content)
  }));
}

export async function saveBoardMemoryAction(
  slug: string,
  input: z.input<typeof boardMemory.saveBoardMemoryInput>,
): Promise<ActionState> {
  return workspaceAction(
    slug,
    boardMemory.saveBoardMemoryInput,
    input,
    async (ctx, parsed) => {
      const { conflict, memory } = await boardMemory.saveBoardMemory(ctx, parsed);
      return conflict ? { conflict: true, memory } : { memory, success: "Board memory saved." };
    },
    undefined,
    true,
  );
}

export async function appendBoardMemoryAction(
  slug: string,
  input: z.input<typeof boardMemory.appendBoardMemoryInput>,
): Promise<ActionState> {
  return workspaceAction(
    slug,
    boardMemory.appendBoardMemoryInput,
    input,
    async (ctx, parsed) => ({ memory: await boardMemory.appendBoardMemory(ctx, parsed), success: "Saved to board memory." }),
    undefined,
    true,
  );
}

export async function taskPromptAction(slug: string, input: z.input<typeof promptInput>): Promise<ActionState> {
  const user = await requireUser();
  return runAction(promptInput, input, async ({ action, taskId, version, content }) => {
    if (action === "generate") await generatePrompt(user.id, slug, taskId, version);
    else {
      if (action === "edit" && !content) return { error: "Enter a prompt." };
      await withWorkspace(user.id, slug, ctx => savePrompt(ctx, taskId, version, {
        source: "manual", content: action === "remove" ? null : content!,
      }));
    }
    revalidatePath("/w/[slug]/b/[key]", "page");
    return {};
  });
}
