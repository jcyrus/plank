import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { assistantsSupported, mcpAddress } from "@/lib/auth/assistants";
import { getAuth } from "@/lib/auth/server";
import { withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { listWorkspaces } from "@/services/workspaces";

const workspaceList = z.object({
  workspaces: z.array(z.object({ slug: z.string(), name: z.string(), role: z.string() })),
});

function createServer(userId: string): McpServer {
  const server = new McpServer({ name: "plank", title: "Plank", version: "1.0.0" });
  server.registerTool(
    "list_workspaces",
    {
      title: "List workspaces",
      description: "Lists the Plank workspaces this person can open, with their role in each.",
      outputSchema: workspaceList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const found = await withUser(userId, (db) => listWorkspaces(db, userId));
      const result = { workspaces: found.map(({ slug, name, role }) => ({ slug, name, role })) };
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    },
  );
  return server;
}

async function handler(request: Request): Promise<Response> {
  const { APP_URL } = env();
  if (!assistantsSupported(APP_URL)) return new Response("Not found", { status: 404 });
  const serve = requireMcpAuth(
    await getAuth(),
    async (authorized, claims) => {
      const userId = z.uuid().parse(claims.sub);
      return createMcpHandler(() => createServer(userId)).fetch(authorized);
    },
    { resource: mcpAddress(APP_URL), requiredScopes: ["tasks:read"], challengeScopes: ["tasks:read", "tasks:create"] },
  );
  return serve(request);
}

export { handler as DELETE, handler as GET, handler as POST };
