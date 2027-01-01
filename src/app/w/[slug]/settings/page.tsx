import { SettingsTabs } from "@/components/common/settings-tabs";
import { People } from "../members/people";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccentPicker } from "@/components/common/accent-picker";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { loadWorkspace } from "@/lib/workspace-page";
import { aiService } from "@/lib/ai";
import { chatAllowed, chatReadsContent } from "@/services/ai-usage";
import { assistantsAllowed, assistantWritesAllowed } from "@/services/assistants";
import { listLabels } from "@/services/boards";
import { updateWorkspaceAction } from "../actions";
import { AiSettings } from "./ai";
import { LabelSettings } from "./labels";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  const { slug } = await params;
  const { workspace, role, labels, assistants, writes, chat, chatReads } = await loadWorkspace(slug, async (ctx) => ({
    workspace: ctx.workspace,
    role: ctx.role,
    labels: await listLabels(ctx),
    assistants: await assistantsAllowed(ctx),
    writes: await assistantWritesAllowed(ctx),
    chat: await chatAllowed(ctx),
    chatReads: await chatReadsContent(ctx),
  }));
  if (role !== "admin") notFound();
  return (
    <SettingsTabs
      title="Workspace settings"
      sections={[
        { id: "general", name: "General", content: (
          <section
            className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)"
          >
            <div>
              <h2>General</h2>
              <p className="text-xs text-muted-foreground">Workspace address · /w/{slug}</p>
            </div>
            <ActionForm action={updateWorkspaceAction.bind(null, slug)} submit="Save changes">
              <Field label="Workspace name" htmlFor="name">
                <Input id="name" name="name" required maxLength={80} defaultValue={workspace.name} />
              </Field>
              <AccentPicker slug={slug} defaultValue={workspace.accent} />
            </ActionForm>
          </section>
        ) },
        { id: "members", name: "People", content: <People slug={slug} /> },
        { id: "labels", name: "Labels", content: <LabelSettings slug={slug} labels={labels} /> },
        { id: "ai", name: "AI", content: <AiSettings slug={slug} assistants={assistants} writes={writes} chat={chat} chatReads={chatReads} service={aiService()} /> },
      ]}
    />
  );
}
