import type { Metadata } from "next";
import Link from "next/link";
import { Meter } from "@/components/common/meter";
import { aiService } from "@/lib/ai";
import { assistantName, assistantsSupported, mcpAddress, returnsTo } from "@/lib/auth/assistants";
import { env } from "@/lib/env";
import { notFound } from "next/navigation";
import { loadWorkspace } from "@/lib/workspace-page";
import { type Allowance, chatAllowed, monthName, myAllowance, resetText } from "@/services/ai-usage";
import { assistantWritesAllowed, assistantsAllowed, listConnections } from "@/services/assistants";
import { Connections } from "./connections";
import { Setup } from "./setup";

export const metadata: Metadata = { title: "Assistants" };

export default async function AssistantsPage({ params }: PageProps<"/w/[slug]/assistants">) {
  const { slug } = await params;
  const { allowed, writes, connections, chat, allowance, role, name } = await loadWorkspace(slug, async (ctx) => ctx.role === "guest" ? notFound() : ({
    allowed: await assistantsAllowed(ctx),
    writes: await assistantWritesAllowed(ctx),
    connections: await listConnections(ctx),
    chat: await chatAllowed(ctx),
    allowance: await myAllowance(ctx.db),
    role: ctx.role,
    name: ctx.workspace.name,
  }));
  const { APP_URL } = env();
  const supported = assistantsSupported(APP_URL);
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <header className="grid gap-1">
        <h1>Assistants</h1>
        <p className="text-muted-foreground">Use your own assistant to read project context and create tasks on your plan.</p>
        {allowed && <p className="text-sm text-muted-foreground">{writes
          ? "This workspace also allows edits, moves, comments and memory notes. Reconnect to approve new permissions."
          : "An admin can enable edits, moves, comments and memory notes in workspace settings."}</p>}
      </header>
      {aiService() &&
        role !== "viewer" &&
        (chat && allowance.ready ? (
          <Usage allowance={allowance} />
        ) : (
          <Notice title="Chat in Plank is off">
            {chat ? (
              "Whoever runs this Plank has yet to set its monthly limits."
            ) : role === "admin" ? (
              <>
                Turn it on in{" "}
                <Link href={`/w/${slug}/settings#ai`} className="font-medium text-primary-text underline-offset-4 hover:underline">
                  workspace settings
                </Link>
                .
              </>
            ) : (
              "A workspace admin can turn it on."
            )}
          </Notice>
        ))}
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

function Usage({ allowance: { percent, instanceFull, chatCards, assistantCards } }: { allowance: Allowance }) {
  return (
    <section className="grid gap-3 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2>Your AI use in {monthName(new Date().toISOString())}</h2>
        <p className="text-[13px] text-muted-foreground">Starts again on {resetText()}</p>
      </div>
      <p className="text-muted-foreground">
        <strong className="mr-1.5 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">{percent}%</strong>
        of your monthly allowance for chat in Plank, across all your workspaces
      </p>
      <Meter percent={percent} className="h-2" />
      {instanceFull && percent < 100 && <p>This Plank has used its whole allowance for the month, so chat is paused for everyone.</p>}
      <p className="text-[13px] text-muted-foreground tabular-nums">
        Tasks created: {chatCards} from chat, {assistantCards} by your own assistants, which do not use this allowance.
      </p>
    </section>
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
