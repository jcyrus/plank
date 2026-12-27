"use client";

import { type Ref, useImperativeHandle, useState } from "react";
import type { Person } from "@/services/boards";
import { MentionTextarea } from "./mention-textarea";

export interface DescriptionEditorProps {
  initial: string;
  people: Person[];
  onMention: (userId: string) => void;
  /** Called on each edit with whether the text now differs from `initial`. */
  onDirty: (dirty: boolean) => void;
  onSave: () => void;
  handle: Ref<DescriptionHandle>;
}
export interface DescriptionHandle {
  /** The text as Markdown. Reading it on demand spares long texts the work on every key press. */
  read: () => string;
}

/** The description as Markdown source. Also stands in if the rich editor cannot be downloaded. */
export function PlainDescription({ initial, people, onMention, onDirty, onSave, handle }: DescriptionEditorProps) {
  const [value, setValue] = useState(initial);
  useImperativeHandle(handle, () => ({ read: () => value }), [value]);
  return (
    <MentionTextarea
      autoFocus
      aria-label="Description"
      rows={10}
      people={people}
      onMention={onMention}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onDirty(next !== initial);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        onSave();
      }}
    />
  );
}
