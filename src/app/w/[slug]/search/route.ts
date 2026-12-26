import { getUser } from "@/lib/auth/session";
import { withWorkspace, WorkspaceNotFoundError } from "@/lib/db/tenant";
import { searchTasks } from "@/services/search";

export async function GET(request: Request, { params }: RouteContext<"/w/[slug]/search">): Promise<Response> {
  const user = await getUser();
  if (!user) return new Response(null, { status: 401 });
  const { slug } = await params;
  const text = new URL(request.url).searchParams.get("q") ?? "";
  try {
    const tasks = await withWorkspace(user.id, slug, (ctx) => searchTasks(ctx, text));
    return Response.json(tasks, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceNotFoundError) return new Response(null, { status: 404 });
    console.error("Search failed:", error);
    return new Response(null, { status: 500 });
  }
}
