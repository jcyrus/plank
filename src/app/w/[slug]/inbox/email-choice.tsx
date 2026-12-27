"use client";

import { useOptimistic } from "react";
import { ErrorBanner } from "@/components/board/task-bits";
import { useMutation } from "@/hooks/use-mutation";
import { wantEmailAction } from "./actions";

export function EmailChoice({ slug, on }: { slug: string; on: boolean }) {
  const { mutate, pending, error, dismiss } = useMutation();
  const [shown, show] = useOptimistic(on);
  return (
    <div className="grid gap-2" data-saving={pending || undefined}>
      <label className="flex items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card px-4 py-3 text-[13px] shadow-(--card-shadow)">
        <span className="min-w-0 font-medium">
          Also email me about new assignments and mentions, in all my workspaces
        </span>
        <span className="relative inline-flex h-6 w-10 shrink-0 items-center">
          <input
            type="checkbox"
            checked={shown}
            onChange={(event) => {
              const next = event.target.checked;
              mutate(() => wantEmailAction(slug, { on: next }), { optimistic: () => show(next) });
            }}
            className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0"
          />
          <span
            aria-hidden
            className="pointer-events-none h-6 w-10 rounded-full bg-foreground/[0.14] transition-colors duration-200 peer-checked:bg-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/40 dark:bg-white/[0.18]"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] peer-checked:translate-x-4"
          />
        </span>
      </label>
      <ErrorBanner message={error} onDismiss={dismiss} />
    </div>
  );
}
