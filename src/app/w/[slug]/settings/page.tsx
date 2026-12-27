import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccentPicker } from "@/components/common/accent-picker";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { loadWorkspace } from "@/lib/workspace-page";
import { listLabels } from "@/services/boards";
import { updateWorkspaceAction } from "../actions";
import { LabelSettings } from "./labels";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  const { slug } = await params;
  const { workspace, role, labels } = await loadWorkspace(slug, async (ctx) => ({
    workspace: ctx.workspace,
    role: ctx.role,
    labels: await listLabels(ctx),
  }));
  if (role !== "admin") notFound();
  return (
    <div className="grid max-w-xl gap-6">
      <h1>Settings</h1>
      <section className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
        <h2>General</h2>
        <ActionForm action={updateWorkspaceAction.bind(null, slug)} submit="Save changes">
          <Field label="Workspace name" htmlFor="name">
            <Input id="name" name="name" required maxLength={80} defaultValue={workspace.name} />
          </Field>
          <AccentPicker slug={slug} defaultValue={workspace.accent} />
        </ActionForm>
      </section>
      <LabelSettings slug={slug} labels={labels} />
    </div>
  );
}
