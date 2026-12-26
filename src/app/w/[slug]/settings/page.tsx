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
    <div className="grid max-w-md gap-8">
      <h1>Settings</h1>
      <ActionForm action={updateWorkspaceAction.bind(null, slug)} submit="Save changes">
        <Field label="Workspace name" htmlFor="name">
          <Input id="name" name="name" required maxLength={80} defaultValue={workspace.name} />
        </Field>
        <AccentPicker slug={slug} defaultValue={workspace.accent} />
      </ActionForm>
      <LabelSettings slug={slug} labels={labels} />
    </div>
  );
}
