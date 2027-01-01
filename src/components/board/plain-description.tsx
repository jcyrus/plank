"use client";

import { type Ref, useImperativeHandle, useState } from "react";
import { imagePath } from "@/lib/media";
import type { Person } from "@/services/boards";
import { MentionTextarea } from "./mention-textarea";

export interface DescriptionEditorProps {
  /** What the text is, for screen readers. A task's description unless said otherwise. */
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  pasteImages: (data: DataTransfer | null) => string[] | null;
  imageSource: (id: string) => string | undefined;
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
export function PlainDescription({ label = "Description", autoFocus = true, pasteImages, initial, people, onMention, onDirty, onSave, handle }: DescriptionEditorProps) {
  const [value, setValue] = useState(initial);
  useImperativeHandle(handle, () => ({ read: () => value }), [value]);
  return (
    <MentionTextarea
      autoFocus={autoFocus}
      aria-label={label}
      rows={10}
      people={people}
      onMention={onMention}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onDirty(next !== initial);
      }}
      onPaste={(event) => {
        const ids = pasteImages(event.clipboardData);
        if (!ids) return;
        event.preventDefault();
        if (!ids.length) return;
        const field = event.currentTarget;
        field.setRangeText(ids.map(id => `![Screenshot](${imagePath(id)})`).join("\n"), field.selectionStart, field.selectionEnd, "end");
        setValue(field.value);
        onDirty(true);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        onSave();
      }}
    />
  );
}
