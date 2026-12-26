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
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={shown}
          onChange={(event) => {
            const next = event.target.checked;
            mutate(() => wantEmailAction(slug, { on: next }), { optimistic: () => show(next) });
          }}
        />
        Also email me about new assignments and mentions, in all my workspaces
      </label>
      <ErrorBanner message={error} onDismiss={dismiss} />
    </div>
  );
}
