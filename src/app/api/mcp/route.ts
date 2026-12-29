import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ASSISTANT_SCOPES, assistantsSupported, mcpAddress } from "@/lib/auth/assistants";
import { getAuth } from "@/lib/auth/server";
import { withAssistant, withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { deliverSoon } from "@/lib/maintenance";
import { createAssistantServer } from "@/services/assistant-tools";

const token = z.object({ sub: z.uuid(), azp: z.string().min(1), scope: z.string() });

/** Where outside assistants, such as Claude, work on boards for the person who connected them. */
async function handler(request: Request): Promise<Response> {
  const { APP_URL } = env();
  if (!assistantsSupported(APP_URL)) return new Response("Not found", { status: 404 });
  const serve = requireMcpAuth(
    await getAuth(),
    async (authorized, claims) => {
      const { sub: userId, azp: clientId, scope } = token.parse(claims);
      const scopes = scope.split(" ");
      return createMcpHandler(() =>
        createAssistantServer({
          tenant: { withUser, withAssistant },
          userId,
          clientId,
          scopes,
          appUrl: APP_URL,
          onNotify: deliverSoon,
        }),
      ).fetch(authorized);
    },
    { resource: mcpAddress(APP_URL), requiredScopes: ["tasks:read"], challengeScopes: ASSISTANT_SCOPES.filter((s) => s !== "offline_access") },
  );
  return serve(request);
}

export { handler as DELETE, handler as GET, handler as POST };
