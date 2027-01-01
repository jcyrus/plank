"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { saveBoardMemoryAction } from "@/app/w/[slug]/b/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { type BoardMemoryData, MAX_BOARD_MEMORY } from "@/lib/drafts";

interface Props {
  slug: string;
  boardId: string;
  initial: BoardMemoryData;
  compact?: boolean;
  onSaved?: (memory: BoardMemoryData) => void;
  onClose?: () => void;
}

const PLACEHOLDER = [
  "- Stack: Next.js, PostgreSQL, Tailwind",
  "- Column rules: Ready means requirements and copy are approved",
  "- Labels: Use Bug only for regressions in production",
  "- Ownership: Ada reviews backend API tasks",
].join("\n");

/** Shared Markdown memory editor for a board, reused in Chat and Board settings. */
export function BoardMemoryEditor({ slug, boardId, initial, compact = false, onSaved, onClose }: Props) {
  const router = useRouter();
  const id = useId();
  const [content, setContent] = useState(initial.content);
  const [savedContent, setSavedContent] = useState(initial.content);
  const [version, setVersion] = useState(initial.version);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflictMemory, setConflictMemory] = useState<BoardMemoryData | null>(null);
  const [pending, startSaving] = useTransition();

  const dirty = content !== savedContent;

  // Keep in sync when a chat suggestion saves newer memory while the editor has no unsaved edits.
  if (initial.version > version && !dirty) {
    setContent(initial.content);
    setSavedContent(initial.content);
    setVersion(initial.version);
  }

  function save(): void {
    if (pending || !dirty) return;
    setError(null);
    setNotice(null);
    setConflictMemory(null);
    startSaving(async () => {
      try {
        const result = await saveBoardMemoryAction(slug, {
          boardId,
          content,
          expectedVersion: version,
        });
        if (result.conflict && result.memory) {
          setConflictMemory(result.memory);
          setError("Someone else updated board memory while you were editing.");
          return;
        }
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.memory) {
          setContent(result.memory.content);
          setSavedContent(result.memory.content);
          setVersion(result.memory.version);
          onSaved?.(result.memory);
        }
        setNotice(result.success ?? "Board memory saved.");
        router.refresh();
      } catch {
        setError("Plank could not be reached. Your changes are kept here.");
      }
    });
  }

  function loadLatest(): void {
    if (!conflictMemory) return;
    setContent(conflictMemory.content);
    setSavedContent(conflictMemory.content);
    setVersion(conflictMemory.version);
    setConflictMemory(null);
    setError(null);
    setNotice("Loaded the latest saved memory.");
  }

  return (
    <form
      className={compact ? "grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 plank-scroll" : "grid gap-3"}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="grid gap-1">
        <Label htmlFor={id} className={compact ? "font-semibold" : "sr-only"}>
          Board memory
        </Label>
        <p className="text-[12.5px] text-muted-foreground">
          Shared context for this board. AI chat reads this when it answers or drafts tasks.
        </p>
      </div>
      <Textarea
        id={id}
        aria-label="Board memory"
        value={content}
        maxLength={MAX_BOARD_MEMORY}
        rows={compact ? 12 : 10}
        placeholder={PLACEHOLDER}
        disabled={pending}
        onChange={(event) => {
          setContent(event.target.value);
          setNotice(null);
        }}
        className={compact ? "plank-scroll max-h-[24rem] min-h-48 resize-y text-[13px]" : "plank-scroll min-h-44 resize-y text-[13px]"}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-[11.5px] text-muted-foreground tabular-nums">
          {content.length.toLocaleString("en-GB")} / {MAX_BOARD_MEMORY.toLocaleString("en-GB")}
          {dirty && " · Unsaved changes"}
        </span>
        {onClose && (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onClose}>
            Back to chat
          </Button>
        )}
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          {pending ? "Saving" : "Save memory"}
        </Button>
      </div>
      {error && (
        <div role="alert" className="grid justify-items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/[0.08] px-3 py-2.5 text-[12.5px] text-destructive">
          <p>{error}</p>
          {conflictMemory && (
            <Button type="button" variant="outline" size="sm" className="text-foreground" onClick={loadLatest}>
              Load latest
            </Button>
          )}
        </div>
      )}
      {notice && !error && (
        <p role="status" className="text-[12.5px] text-muted-foreground">
          {notice}
        </p>
      )}
    </form>
  );
}
