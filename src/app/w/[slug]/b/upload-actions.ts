"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, runAction } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { withWorkspace } from "@/lib/db/tenant";
import { storedSize, uploadLimit, uploadUrl } from "@/lib/storage";
import { workspaceAction } from "@/lib/workspace-action";
import * as files from "@/services/attachments";

export async function startUploadAction(
  slug: string,
  input: z.input<typeof files.startUploadInput>,
): Promise<ActionState> {
  return workspaceAction(
    slug,
    files.startUploadInput,
    input,
    async (ctx, parsed) => {
      const { id, key } = await files.startUpload(ctx, parsed, uploadLimit());
      return { upload: { id, url: await uploadUrl(key, parsed.size) } };
    },
    files.attachmentError,
  );
}

export async function finishUploadAction(
  slug: string,
  input: z.input<typeof files.attachmentInput>,
): Promise<ActionState> {
  const user = await requireUser();
  return runAction(files.attachmentInput, input, async ({ attachmentId }) => {
    await files.finishUpload((fn) => withWorkspace(user.id, slug, fn), attachmentId, storedSize);
    revalidatePath("/w/[slug]", "layout");
    return {};
  });
}

export async function deleteAttachmentAction(
  slug: string,
  input: z.input<typeof files.attachmentInput>,
): Promise<ActionState> {
  return workspaceAction(slug, files.attachmentInput, input, files.deleteAttachment, undefined, true);
}

export async function discardImageAction(slug: string, input: { taskId: string; id: string }) {
  return workspaceAction(slug, z.object({ taskId: z.uuid(), id: z.uuid() }), input, files.discardImage, undefined, true);
}
