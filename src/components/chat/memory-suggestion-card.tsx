"use client";

import { BookmarkPlusIcon, CheckIcon, PencilIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MEMORY_ENTRY } from "@/lib/drafts";
import type { ShownMemorySuggestion } from "./use-chat";

interface Props {
  suggestions: ShownMemorySuggestion[];
  busy: boolean;
  onChange: (id: string, entry: string) => void;
  onSave: (suggestion: ShownMemorySuggestion) => void;
  onDismiss: (id: string) => void;
}

/** Review card for durable board memory notes suggested by AI during chat. */
export function MemorySuggestionCard({ suggestions, busy, onChange, onSave, onDismiss }: Props) {
  if (!suggestions.length) return null;
  return (
    <section aria-label="Suggested board memory" className="grid gap-2">
      <h3 className="flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
        <BookmarkPlusIcon aria-hidden className="size-3.5" />
        Suggested board memory
      </h3>
      <ul className="divide-y divide-border/70 rounded-xl border border-border/80 bg-card">
        {suggestions.map((item) => (
          <MemorySuggestionRow
            key={item.id}
            item={item}
            busy={busy}
            onChange={(entry) => onChange(item.id, entry)}
            onSave={() => onSave(item)}
            onDismiss={() => onDismiss(item.id)}
          />
        ))}
      </ul>
    </section>
  );
}

function MemorySuggestionRow({
  item,
  busy,
  onChange,
  onSave,
  onDismiss,
}: {
  item: ShownMemorySuggestion;
  busy: boolean;
  onChange: (entry: string) => void;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const [editing, setEditing] = useState(false);

  if (item.saved) {
    return (
      <li className="flex items-start gap-2.5 px-3.5 py-3">
        <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span className="min-w-0 flex-1 text-[13px] wrap-anywhere">{item.entry}</span>
      </li>
    );
  }

  return (
    <li className="px-3.5 py-3">
      <article aria-label={`Memory suggestion: ${item.entry}`}>
        <fieldset disabled={busy || item.saving} className="grid gap-2">
          {item.error && (
            <p role="alert" className="rounded-[9px] bg-destructive/[0.08] px-2.5 py-2 text-[12.5px] text-destructive">
              {item.error}
            </p>
          )}
          {editing ? (
            <Textarea
              aria-label="Memory note"
              rows={3}
              maxLength={MAX_MEMORY_ENTRY}
              value={item.entry}
              onChange={(event) => onChange(event.target.value)}
              className="text-[13px]"
            />
          ) : (
            <p className="text-[13px] wrap-anywhere whitespace-pre-wrap">{item.entry}</p>
          )}
          {item.reason && <p className="text-[12px] text-muted-foreground wrap-anywhere">{item.reason}</p>}
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              disabled={!item.entry.trim() || item.saving}
              onClick={onSave}
            >
              <BookmarkPlusIcon /> {item.saving ? "Saving" : "Save to memory"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={editing ? "Done editing memory note" : "Edit memory note"}
              onClick={() => setEditing(!editing)}
            >
              {editing ? <CheckIcon /> : <PencilIcon />} {editing ? "Done" : "Edit"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto text-muted-foreground"
              aria-label="Dismiss memory note"
              onClick={onDismiss}
            >
              Dismiss
            </Button>
          </div>
        </fieldset>
      </article>
    </li>
  );
}
