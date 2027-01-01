import { after } from "next/server";
import { chatModel } from "@/lib/ai";
import { getUser } from "@/lib/auth/session";
import { withUser, withWorkspace, WorkspaceNotFoundError } from "@/lib/db/tenant";
import { type ChatEvent, chatInput } from "@/lib/drafts";
import { env } from "@/lib/env";
import { startChat } from "@/services/chat";
import { UserError } from "@/services/errors";

export const maxDuration = 120;

const MAX_BODY = 1_000_000;
const refuse = (status: number, error: string): Response => Response.json({ error }, { status });

/** Answers one chat message as lines of JSON, each a ChatEvent, and saves both for the person who asked. */
export async function POST(request: Request, { params }: RouteContext<"/w/[slug]/chat">): Promise<Response> {
  // Only Plank's own pages may spend someone's allowance.
  if (request.headers.get("origin") !== env().APP_URL) return refuse(403, "Open Plank and try again.");
  const user = await getUser();
  if (!user) return refuse(401, "You have been signed out. Sign in again in another tab, then try again here.");
  const chat = chatModel();
  if (!chat) return refuse(404, "This Plank has no AI service set up.");
  const { slug } = await params;
  const body = await request.text();
  if (body.length > MAX_BODY) return refuse(413, "This chat has grown too long. Start a new one.");

  let run: Awaited<ReturnType<typeof startChat>>;
  try {
    const parsed = chatInput.safeParse(JSON.parse(body));
    if (!parsed.success) return refuse(400, "Plank could not read that message. Reload the page and try again.");
    run = await startChat({ tenant: { withUser, withWorkspace }, userId: user.id, slug, chat }, parsed.data);
  } catch (error) {
    if (error instanceof UserError) return refuse(409, error.message);
    if (error instanceof WorkspaceNotFoundError) return refuse(404, "You can no longer open this workspace.");
    if (error instanceof SyntaxError) return refuse(400, "Plank could not read that message. Reload the page and try again.");
    console.error("Chat could not start:", error);
    return refuse(500, "Something went wrong in Plank. Try again.");
  }

  const stopped = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: ChatEvent): void => {
        if (!stopped.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      const finished = run(emit, stopped.signal).finally(() => {
        if (!stopped.signal.aborted) controller.close();
      });
      // Someone who presses Stop or leaves is still charged only for what was used.
      after(() => finished);
    },
    cancel: () => stopped.abort(),
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
