import type { Metadata } from "next";
import Link from "next/link";
import { assistantName, assistantsSupported, mcpAddress, returnsTo } from "@/lib/auth/assistants";
import { env } from "@/lib/env";
import { loadWorkspace } from "@/lib/workspace-page";
import { assistantsAllowed, listConnections } from "@/services/assistants";
import { Connections } from "./connections";
import { Setup } from "./setup";

export const metadata: Metadata = { title: "Assistants" };

export default async function AssistantsPage({ params }: PageProps<"/w/[slug]/assistants">) {
  const { slug } = await params;
  const { allowed, connections, role, name } = await loadWorkspace(slug, async (ctx) => ({
    allowed: await assistantsAllowed(ctx),
    connections: await listConnections(ctx),
    role: ctx.role,
    name: ctx.workspace.name,
  }));
  const { APP_URL } = env();
  const supported = assistantsSupported(APP_URL);
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <header className="grid gap-1">
        <h1>Assistants</h1>
        <p className="text-muted-foreground">Create Plank tasks from your own Claude, ChatGPT or Gemini. It runs on your plan with them.</p>
      </header>
      {!supported ? (
        <Notice title="Assistants need HTTPS">This Plank is not served over HTTPS, so assistants cannot connect to it.</Notice>
      ) : !allowed ? (
        <Notice title={`Assistants are off in ${name}`}>
          {role === "admin" ? (
            <>
              Turn them on in{" "}
              <Link href={`/w/${slug}/settings#ai`} className="font-medium text-primary-text underline-offset-4 hover:underline">
                workspace settings
              </Link>{" "}
              to connect Claude, ChatGPT or Gemini.
            </>
          ) : (
            "A workspace admin can let people connect Claude, ChatGPT or Gemini."
          )}
        </Notice>
      ) : null}
      {connections.length > 0 && (
        <Connections
          slug={slug}
          allowed={supported && allowed}
          workspace={name}
          connections={connections.map((connection) => ({
            clientId: connection.clientId,
            name: assistantName(connection.name),
            origin: [...new Set(connection.redirectUris.map(returnsTo))].join(" or "),
            lastUsedAt: connection.lastUsedAt,
            workspaces: connection.workspaces,
            here: connection.here,
          }))}
        />
      )}
      {supported && allowed && <Setup address={mcpAddress(APP_URL)} viewer={role === "viewer"} />}
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
      <h2>{title}</h2>
      <p className="text-muted-foreground">{children}</p>
    </section>
  );
}
