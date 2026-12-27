"use client";

import { useState } from "react";
import { ActionForm, Field } from "@/components/common/form";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { createBoardAction } from "../../b/actions";

/** "Website redesign" becomes WR; "Website" becomes WEB. */
function toKey(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .toUpperCase()
    .split(/\s+/);
  const key = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "").slice(0, 3);
  return key.replace(/^[0-9]+/, "").slice(0, 10);
}

export function NewBoardForm({ slug }: { slug: string }) {
  const [name, setName] = useState("");
  const [customKey, setCustomKey] = useState<string>();
  const key = customKey ?? toKey(name);
  return (
    <ActionForm action={createBoardAction.bind(null, slug)} submit="Create board">
      <Field label="Board name" htmlFor="name">
        <Input
          id="name"
          name="name"
          required
          maxLength={80}
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field
        label="Key"
        htmlFor="key"
        hint={`Tasks will be called ${key || "WEB"}-1, ${key || "WEB"}-2. This cannot be changed later.`}
      >
        <Input
          id="key"
          name="key"
          required
          maxLength={10}
          className="w-32 font-mono uppercase"
          value={key}
          onChange={(e) => setCustomKey(e.target.value.toUpperCase())}
        />
      </Field>
      <Field
        label="Visibility"
        htmlFor="visibility"
        hint="Restricted boards are visible only to workspace admins and people you add in board settings."
      >
        <NativeSelect id="visibility" name="visibility">
          <NativeSelectOption value="workspace">Workspace</NativeSelectOption>
          <NativeSelectOption value="restricted">Restricted</NativeSelectOption>
        </NativeSelect>
      </Field>
    </ActionForm>
  );
}
