import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withWorkspace, WorkspaceNotFoundError } from "@/lib/db/tenant";
import { mediaHeader, streamMedia, storageEnabled } from "@/lib/storage";
import { findAttachment } from "@/services/attachments";

import { mediaType, matchesMedia } from "@/lib/media";

export async function GET(request: Request, { params }: RouteContext<"/w/[slug]/files/[id]/preview">): Promise<Response> {
  const user = await requireUser();
  const { slug, id } = await params;
  const missing = new Response("This file does not exist, or you do not have access to it.", { status: 404 });
  if (!z.uuid().safeParse(id).success || !storageEnabled()) return missing;
  try {
    const file = await withWorkspace(user.id, slug, (ctx) => findAttachment(ctx, id));
    if (!file) return missing;
    const type = mediaType(file.name);
    if (!type || !matchesMedia(type, await mediaHeader(file.key))) return new Response(null, { status: 415 });
    return await streamMedia(file.key, type, request);
  } catch (error) {
    if (error instanceof WorkspaceNotFoundError) return missing;
    throw error;
  }
}
