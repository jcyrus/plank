"use client";

import { CheckIcon, CopyIcon, EllipsisIcon, SparklesIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { taskPromptAction } from "@/app/w/[slug]/b/actions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import type { PromptState } from "@/services/task-prompts";
import { useBoard } from "./board-context";
import { LocalTime } from "./task-bits";

export type PanelPrompt = PromptState & { canGenerate: boolean };

export function TaskAgentPrompt({ prompt, taskId, editable, hasDraft, onDraft }: {
  prompt: PanelPrompt;
  taskId: string;
  editable: boolean;
  hasDraft: () => boolean;
  onDraft: (dirty: boolean) => void;
}) {
  const { slug } = useBoard();
  const { saved, canGenerate, version } = prompt;
  const [draft, setDraft] = useState<{ content: string; version: number } | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  function edit(next: typeof draft) {
    setDraft(next);
    onDraft(!!next && next.content !== saved?.content);
  }

  function change(action: "generate" | "edit" | "remove") {
    if (hasDraft()) return setError("Save your task changes first.");
    if (action === "remove" && !window.confirm("Remove the shared prompt for everyone?")) return;
    if (action === "generate" && saved && !window.confirm("Use AI to replace the shared prompt for everyone?")) return;
    setError("");
    start(async () => {
      try {
        const result = await taskPromptAction(slug, {
          taskId, action, version: draft?.version ?? version, content: draft?.content,
        });
        if (result.error) setError(result.error);
        else edit(null);
      } catch {
        setError("Could not update the prompt. Refresh and try again.");
      }
    });
  }

  async function copy() {
    if (!saved) return;
    try {
      await navigator.clipboard.writeText(saved.content);
      setCopied(true);
      setError("");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Open the preview and copy the text manually.");
    }
  }

  if (!saved && !draft && !(editable && canGenerate)) return null;
  return (
    <section aria-label="Agent prompt" className="min-w-0 space-y-2 text-sm">
      {draft ? (
        <>
          <Textarea aria-label="Edit agent prompt" className="min-h-48" maxLength={16000} disabled={pending}
            value={draft.content} onChange={e => edit({ ...draft, content: e.target.value })} />
          <div className="flex gap-2">
            <Button size="sm" disabled={pending || !draft.content.trim()} onClick={() => change("edit")}>Save prompt</Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => edit(null)}>Cancel</Button>
          </div>
        </>
      ) : saved ? (
        <>
          <div className="flex flex-wrap items-center gap-1">
            <h3 className="mr-auto font-medium">Agent prompt</h3>
            <Button size="sm" variant="outline" onClick={copy} aria-live="polite">
              {copied ? <><CheckIcon /> Copied</> : <><CopyIcon /> Copy prompt</>}
            </Button>
            {editable && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" disabled={pending} aria-label="Prompt actions" />}>
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canGenerate && <DropdownMenuItem onClick={() => change("generate")}>Regenerate</DropdownMenuItem>}
                  <DropdownMenuItem onClick={() => edit({ content: saved.content, version })}>Edit</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => change("remove")}>Remove</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {saved.source === "mcp" ? "External agent" : saved.source === "plank_ai" ? "Plank AI" : "Edited"}
            {" · "}{saved.author || "Former member"}{" · "}<LocalTime date={saved.updatedAt} />
          </p>
          {saved.stale && <p role="status">This prompt may be outdated. The task has changed.</p>}
          <details>
            <summary className="cursor-pointer text-muted-foreground">Preview prompt</summary>
            <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere">{saved.content}</pre>
          </details>
          {pending && <p role="status">Updating prompt…</p>}
        </>
      ) : (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => change("generate")}>
          <SparklesIcon /> {pending ? "Generating…" : "Generate prompt"}
        </Button>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </section>
  );
}
