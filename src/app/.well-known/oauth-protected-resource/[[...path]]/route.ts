import { assistantsSupported } from "@/lib/auth/assistants";
import { getAuth } from "@/lib/auth/server";
import { env } from "@/lib/env";

/** Tells assistants that /api/mcp needs signing in, and where. */
export async function GET(request: Request): Promise<Response> {
  if (!assistantsSupported(env().APP_URL)) return new Response("Not found", { status: 404 });
  return (await getAuth()).handler(request);
}
