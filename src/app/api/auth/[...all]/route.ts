import { assistantsSupported } from "@/lib/auth/assistants";
import { ASSISTANT_AUTH_PATHS, AUTH_PATHS } from "@/lib/auth/options";
import { getAuth } from "@/lib/auth/server";
import { env } from "@/lib/env";

async function handler(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^\/api\/auth/, "");
  const reachable = AUTH_PATHS.has(path) || (ASSISTANT_AUTH_PATHS.has(path) && assistantsSupported(env().APP_URL));
  if (!reachable) return new Response("Not found", { status: 404 });
  return (await getAuth()).handler(request);
}

export { handler as GET, handler as POST };
