import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withWorkspace, WorkspaceNotFoundError } from "@/lib/db/tenant";
import { downloadUrl, storageEnabled } from "@/lib/storage";
import { findAttachment } from "@/services/attachments";

/** Checks access on every download, then hands over a link that works for a minute. */
export async function GET(_: Request, { params }: RouteContext<"/w/[slug]/files/[id]">): Promise<Response> {
  const user = await requireUser();
  const { slug, id } = await params;
  const missing = new Response("This file does not exist, or you do not have access to it.", { status: 404 });
  if (!z.uuid().safeParse(id).success || !storageEnabled()) return missing;
  try {
    const file = await withWorkspace(user.id, slug, (ctx) => findAttachment(ctx, id));
    if (!file) return missing;
    return new Response(null, {
      status: 302,
      headers: { Location: await downloadUrl(file.key, file.name), "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof WorkspaceNotFoundError) return missing;
    throw error;
  }
}
