"use client";

import { ErrorBanner } from "@/components/board/task-bits";
import { STARTERS } from "@/lib/page-starters";
import { useNewPage } from "./use-new-page";

interface Props {
  slug: string;
  boardId: string;
  boardKey: string;
  guest: boolean;
  canEdit: boolean;
}

export function EmptyDocs({ slug, boardId, boardKey, guest, canEdit }: Props) {
  const { create, pending, error, dismiss } = useNewPage(slug, boardId, boardKey);
  return (
    <section className="mx-auto grid w-full max-w-xl gap-4 py-8">
      <div className="grid gap-1.5">
        <h1>Knowledgebase</h1>
        <p className="text-muted-foreground">
          {guest
            ? "Nothing has been shared with you here yet."
            : canEdit
              ? "Keep what outlasts a task here: onboarding, specs, reference notes and small tables. Pages stay internal until you share them with guests."
              : "There are no pages on this board yet."}
        </p>
      </div>
      <ErrorBanner message={error} onDismiss={dismiss} />
      {canEdit && (
        <ul aria-label="Start a page" className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
          {STARTERS.map(({ name, hint, title, body, kind }) => (
            <li key={name}>
              <button
                type="button"
                disabled={pending}
                onClick={() => create({ title, body, kind })}
                className="grid w-full gap-0.5 px-4 py-3 text-left -outline-offset-2 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
              >
                <span className="font-medium">{name}</span>
                <span className="text-[12.5px] text-muted-foreground">{hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
