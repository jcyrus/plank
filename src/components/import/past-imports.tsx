"use client";

import Link from "next/link";
import { useState } from "react";
import { undoImportAction } from "@/app/w/[slug]/import/actions";
import { LocalTime } from "@/components/board/task-bits";
import { Button } from "@/components/ui/button";
import { useMutation } from "@/hooks/use-mutation";
import type { PastImport } from "@/services/imports";

export function PastImports({ slug, imports }: { slug: string; imports: PastImport[] }) {
  if (!imports.length) return null;
  return (
    <section className="grid gap-2.5" aria-labelledby="past-imports">
      <h2 id="past-imports" className="px-1">
        Past imports
      </h2>
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
        {imports.map((item) => (
          <Row key={item.id} slug={slug} item={item} />
        ))}
      </ul>
    </section>
  );
}

function Row({ slug, item }: { slug: string; item: PastImport }) {
  const [confirming, setConfirming] = useState(false);
  const { mutate, pending, error } = useMutation();
  const tasks = `${item.tasks} ${item.tasks === 1 ? "task" : "tasks"}`;
  return (
    <li className="grid gap-2 px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="grid min-w-0">
          <span className="truncate">
            <Link href={`/w/${slug}/b/${item.boardKey}`} className="underline-offset-4 hover:underline">
              {item.boardName}
            </Link>
            , {tasks}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {item.fileName}, {item.author}, <LocalTime date={item.createdAt} />
          </span>
        </span>
        {!confirming && (
          <Button variant="ghost" size="sm" aria-label={`Undo import of ${item.fileName}`} onClick={() => setConfirming(true)}>
            Undo
          </Button>
        )}
      </div>
      {confirming && (
        <div className="grid justify-items-start gap-2 rounded-md border p-3">
          <p>
            This deletes {tasks} for good, with any changes, comments and files added since. The board, its columns and labels stay.
          </p>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={() => mutate(() => undoImportAction(slug, { importId: item.id }))}
            >
              Delete imported tasks
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Keep them
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
