import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccentPicker } from "@/components/common/accent-picker";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { loadWorkspace } from "@/lib/workspace-page";
import { updateWorkspaceAction } from "../actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  const { slug } = await params;
  const { workspace, role } = await loadWorkspace(slug, async (ctx) => ({ workspace: ctx.workspace, role: ctx.role }));
  if (role !== "admin") notFound();
  return (
    <div className="grid max-w-md gap-6">
      <h1>Settings</h1>
      <ActionForm action={updateWorkspaceAction.bind(null, slug)} submit="Save changes">
        <Field label="Workspace name" htmlFor="name">
          <Input id="name" name="name" required maxLength={80} defaultValue={workspace.name} />
        </Field>
        <AccentPicker slug={slug} defaultValue={workspace.accent} />
      </ActionForm>
    </div>
  );
}
