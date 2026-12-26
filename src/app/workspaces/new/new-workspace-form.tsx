"use client";

import { useState } from "react";
import { createWorkspaceAction } from "@/app/actions";
import { AccentPicker } from "@/components/common/accent-picker";
import { ActionForm, Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";

const toSlug = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

export function NewWorkspaceForm({ host }: { host: string }) {
  const [name, setName] = useState("");
  const [customSlug, setCustomSlug] = useState<string>();
  const slug = customSlug ?? toSlug(name);
  return (
    <ActionForm action={createWorkspaceAction} submit="Create workspace">
      <Field label="Client or team name" htmlFor="name">
        <Input id="name" name="name" required maxLength={80} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Address" htmlFor="slug" hint={`${host}/w/${slug || "client"}. This cannot be changed later.`}>
        <Input id="slug" name="slug" required maxLength={40} value={slug} onChange={(e) => setCustomSlug(e.target.value)} />
      </Field>
      <AccentPicker slug={slug} defaultValue="harbor" />
    </ActionForm>
  );
}
