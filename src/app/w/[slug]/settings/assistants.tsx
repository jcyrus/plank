"use client";

import { useOptimistic } from "react";
import { ErrorBanner } from "@/components/board/task-bits";
import { Switch } from "@/components/common/switch";
import { useMutation } from "@/hooks/use-mutation";
import { allowAssistantsAction } from "../assistants/actions";

export function AssistantSettings({ slug, on }: { slug: string; on: boolean }) {
  const { mutate, pending, error, dismiss } = useMutation();
  const [shown, show] = useOptimistic(on);
  return (
    <section
      id="ai"
      className="grid scroll-mt-4 gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)"
      data-saving={pending || undefined}
    >
      <h2>AI</h2>
      <label className="flex items-start justify-between gap-5">
        <span className="grid min-w-0 gap-1">
          <span className="font-medium">Allow outside assistants</span>
          <span className="text-[13px] text-muted-foreground">
            People can connect their own Claude, ChatGPT or Gemini. It can read the boards they can open and create tasks as them. It
            cannot change, move or delete anything.
          </span>
        </span>
        <Switch
          checked={shown}
          onChange={(next) => mutate(() => allowAssistantsAction(slug, { on: next }), { optimistic: () => show(next) })}
        />
      </label>
      <p className="text-[13px] text-muted-foreground">
        <strong className="font-medium text-foreground">What leaves Plank:</strong> names of boards, columns, labels and people, and the
        tasks and comments an assistant reads. It goes to the company behind that assistant. Email addresses and attached files are not
        sent, unless someone typed an address into a task. Turning this off disconnects everyone from this workspace at once.
      </p>
      <ErrorBanner message={error} onDismiss={dismiss} />
    </section>
  );
}
