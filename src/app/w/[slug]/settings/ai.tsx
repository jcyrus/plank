"use client";

import { type ReactNode, useOptimistic } from "react";
import { ErrorBanner } from "@/components/board/task-bits";
import { Switch } from "@/components/common/switch";
import { useMutation } from "@/hooks/use-mutation";
import type { ActionState } from "@/lib/action";
import { allowAssistantsAction, allowAssistantWritesAction } from "../assistants/actions";
import { allowChatAction, allowChatReadingAction } from "../chat/actions";

interface Props {
  slug: string;
  assistants: boolean;
  writes: boolean;
  chat: boolean;
  chatReads: boolean;
  /** Who answers the chat, or null if this Plank has no AI service. */
  service: string | null;
}

export function AiSettings({ slug, assistants, writes, chat, chatReads, service }: Props) {
  return (
    <section className="scroll-mt-4 divide-y divide-border/70 rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
      <h2 className="px-5 py-4">AI</h2>
      <Choice
        name="Allow outside assistants"
        on={assistants}
        send={(on) => allowAssistantsAction(slug, { on })}
        leaves="names of boards, columns, labels and people, and the board memory, tasks and comments an assistant reads. It goes to the company behind that assistant. Email addresses and attached files are not sent, unless included in shared text. Turning this off disconnects everyone from this workspace at once."
      >
        People can connect their own Claude, ChatGPT or Gemini. It can read the boards they can open and create tasks as them. It cannot delete anything.
      </Choice>
      {assistants && (
        <Choice
          name="Allow assistants to edit tasks, comment, and add memory"
          on={writes}
          send={(on) => allowAssistantWritesAction(slug, { on })}
          leaves="the same board information as above. Changes appear under the connected person’s account."
        >
          With permission, assistants can edit and move tasks, post comments and append board memory on boards the person can edit.
        </Choice>
      )}
      {service ? (
        <Choice
          name="Allow chat in Plank"
          on={chat}
          send={(on) => allowChatAction(slug, { on })}
          leaves={`the full saved board memory on every turn, drafts submitted for memory improvement, what people type into the chat, the names of the board and its columns, labels and people, and the titles of tasks with the same key words, from any board that person can open. It goes to ${service}, chosen and paid for by whoever runs this Plank. Plank saves chats, each for the person who had it: no one else can read them here, and they can delete them.`}
        >
          People can ask about a board, and those who can edit it can describe work and get draft tasks. Nothing is added until they review it.
        </Choice>
      ) : (
        <div className="grid gap-1 p-5">
          <p className="font-medium">Chat in Plank</p>
          <p className="text-[13px] text-muted-foreground">Not available. Whoever runs this Plank has not set up an AI service.</p>
        </div>
      )}
      {service && chat && (
        <Choice
          name="Let chat read tasks and the knowledgebase"
          on={chatReads}
          send={(on) => allowChatReadingAction(slug, { on })}
          leaves={`also who tasks are assigned to and when they are due. When a question calls for it, the descriptions and comments of tasks on that board, and the pages and tables of its knowledgebase, internal ones included. It goes to ${service}. Email addresses and attached files are not sent, unless included in shared text.`}
        >
          Chat can then answer from what is written on a board, and lists what it read. It reads only what the person asking can open.
        </Choice>
      )}
    </section>
  );
}

interface ChoiceProps {
  name: string;
  on: boolean;
  send: (on: boolean) => Promise<ActionState>;
  /** What is sent outside Plank, and to whom. */
  leaves: string;
  children: ReactNode;
}

function Choice({ name, on, send, leaves, children }: ChoiceProps) {
  const { mutate, pending, error, dismiss } = useMutation();
  const [shown, show] = useOptimistic(on);
  return (
    <div className="grid gap-3 p-5" data-saving={pending || undefined}>
      <label className="flex items-start justify-between gap-5">
        <span className="grid min-w-0 gap-1">
          <span className="font-medium">{name}</span>
          <span className="text-[13px] text-muted-foreground">{children}</span>
        </span>
        <Switch checked={shown} onChange={(next) => mutate(() => send(next), { optimistic: () => show(next) })} />
      </label>
      <p className="text-[13px] text-muted-foreground">
        <strong className="font-medium text-foreground">What leaves Plank:</strong> {leaves}
      </p>
      <ErrorBanner message={error} onDismiss={dismiss} />
    </div>
  );
}
