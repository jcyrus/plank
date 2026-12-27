import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import { assistantsSupported, mcpAddress } from "@/lib/auth/assistants";
import { getAuth } from "@/lib/auth/server";
import { withAssistant, withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { deliverSoon } from "@/lib/maintenance";
import { createAssistantServer } from "@/services/assistant-tools";

const token = z.object({ sub: z.uuid(), azp: z.string().min(1), scope: z.string() });

/** Where outside assistants, such as Claude, read boards and create tasks for the person who connected them. */
async function handler(request: Request): Promise<Response> {
  const { APP_URL } = env();
  if (!assistantsSupported(APP_URL)) return new Response("Not found", { status: 404 });
  const serve = requireMcpAuth(
    await getAuth(),
    async (authorized, claims) => {
      const { sub: userId, azp: clientId, scope } = token.parse(claims);
      const canCreate = scope.split(" ").includes("tasks:create");
      return createMcpHandler(() =>
        createAssistantServer({
          tenant: { withUser, withAssistant },
          userId,
          clientId,
          canCreate,
          appUrl: APP_URL,
          onCreated: deliverSoon,
        }),
      ).fetch(authorized);
    },
    { resource: mcpAddress(APP_URL), requiredScopes: ["tasks:read"], challengeScopes: ["tasks:read", "tasks:create"] },
  );
  return serve(request);
}

export { handler as DELETE, handler as GET, handler as POST };
