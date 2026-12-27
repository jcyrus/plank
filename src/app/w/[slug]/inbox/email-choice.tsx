"use client";

import { useOptimistic } from "react";
import { ErrorBanner } from "@/components/board/task-bits";
import { Switch } from "@/components/common/switch";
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
        <Switch
          checked={shown}
          onChange={(next) => mutate(() => wantEmailAction(slug, { on: next }), { optimistic: () => show(next) })}
        />
      </label>
      <ErrorBanner message={error} onDismiss={dismiss} />
    </div>
  );
}
