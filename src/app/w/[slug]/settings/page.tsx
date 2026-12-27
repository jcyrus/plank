import { People } from "../members/people";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccentPicker } from "@/components/common/accent-picker";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { loadWorkspace } from "@/lib/workspace-page";
import { assistantsAllowed } from "@/services/assistants";
import { listLabels } from "@/services/boards";
import { updateWorkspaceAction } from "../actions";
import { AssistantSettings } from "./assistants";
import { LabelSettings } from "./labels";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  const { slug } = await params;
  const { workspace, role, labels, assistants } = await loadWorkspace(slug, async (ctx) => ({
    workspace: ctx.workspace,
    role: ctx.role,
    labels: await listLabels(ctx),
    assistants: await assistantsAllowed(ctx),
  }));
  if (role !== "admin") notFound();
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <header className="grid gap-2">
        <h1>Workspace settings</h1>
        <nav aria-label="Settings sections" className="flex gap-5 text-sm font-medium text-primary-text">
          <a href="#general">General</a>
          <a href="#members">People</a>
          <a href="#labels">Labels</a>
          <a href="#ai">AI</a>
        </nav>
      </header>
      <section
        id="general"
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
      <section id="members" className="grid gap-3 scroll-mt-4">
        <h2>Members</h2>
        <People slug={slug} />
      </section>
      <div id="labels">
        <LabelSettings slug={slug} labels={labels} />
      </div>
      <AssistantSettings slug={slug} on={assistants} />
    </div>
  );
}
