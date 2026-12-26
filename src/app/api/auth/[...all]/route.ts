import { AUTH_PATHS } from "@/lib/auth/options";
import { getAuth } from "@/lib/auth/server";

async function handler(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^\/api\/auth/, "");
  if (!AUTH_PATHS.has(path)) return new Response("Not found", { status: 404 });
  return (await getAuth()).handler(request);
}

export { handler as GET, handler as POST };
