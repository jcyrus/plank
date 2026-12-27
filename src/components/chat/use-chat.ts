"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { addDraftAction } from "@/app/w/[slug]/chat/actions";
import type { ChatEvent, ChatInput, Draft, SuggestedDraft } from "@/lib/drafts";
import { onLeave } from "@/lib/leave";

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
}
export type ShownDraft = SuggestedDraft & {
  /** The task it became. */
  added?: { key: string; number: number };
  adding?: boolean;
  error?: string;
};

const UNREACHABLE = "Plank could not be reached. Your message is kept. Check your connection and try again.";

/** The reader's own date, not the server's. */
function today(): string {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}

const waiting = (draft: ShownDraft): boolean => !draft.added;
const plain = ({ id, title, description, columnId, priority, dueDate, labelIds, assigneeIds }: Draft): Draft => ({
  id,
  title,
  description,
  columnId,
  priority,
  dueDate,
  labelIds,
  assigneeIds,
});

/** Sends the conversation and calls `on` for each event. Throws if the connection fails part-way. */
async function request(slug: string, input: ChatInput, signal: AbortSignal, on: (event: ChatEvent) => void): Promise<void> {
  const response = await fetch(`/w/${slug}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (!response.ok || !response.body) {
    const refused = (await response.json().catch(() => ({}))) as { error?: string };
    on({ type: "error", message: refused.error ?? "Something went wrong in Plank. Try again." });
    return;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  let complete = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (rest + value).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      const event = JSON.parse(line) as ChatEvent;
      complete ||= event.type === "done" || event.type === "error" || event.type === "drafts";
      on(event);
    }
  }
  if (!complete) throw new Error("The answer was cut off");
}

/** One conversation about one board. It lives only here, and is gone once the page is left. */
export function useChat(slug: string, board: string) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [drafts, setDrafts] = useState<ShownDraft[]>([]);
  /** The drafts the last answer replaced, edits by hand included. */
  const [replaced, setReplaced] = useState<ShownDraft[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const [adding, startAdding] = useTransition();
  const running = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const pending = drafts.filter(waiting);

  useEffect(() => () => running.current?.abort(), []);

  const unsaved = pending.length > 0 || status !== null || adding;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    // Opening or closing a task on this board keeps the chat.
    const stop = onLeave(
      ({ pathname }) => pathname === window.location.pathname || window.confirm("Leave this board? The chat and any drafts you have not added will be lost."),
    );
    return () => {
      window.removeEventListener("beforeunload", warn);
      stop();
    };
  }, [unsaved]);

  async function run(conversation: ChatMessage[]): Promise<void> {
    const controller = new AbortController();
    running.current = controller;
    const reply: ChatMessage = { id: (nextId.current += 1), role: "assistant", text: "" };
    const show = (text: string) => {
      reply.text = text;
      setMessages([...conversation, { ...reply }]);
    };
    setMessages(conversation);
    setError(null);
    setStopped(false);
    setReplaced([]);
    setStatus("Thinking");
    try {
      const input: ChatInput = {
        board,
        today: today(),
        messages: conversation
          .filter(({ text }) => text.trim())
          .slice(-100)
          .map(({ role, text }) => ({ role, text })),
        drafts: pending.map(plain),
      };
      await request(slug, input, controller.signal, (event) => {
        if (controller.signal.aborted) return;
        if (event.type === "status") setStatus(event.text);
        else if (event.type === "text") show(reply.text + event.delta);
        else if (event.type === "drafts") {
          show(event.message);
          setReplaced(pending);
          setDrafts((current) => [...current.filter((draft) => draft.added), ...event.drafts]);
        } else if (event.type === "error") setError(event.message);
        else setPercent(event.percent);
      });
      // Brings the meter in the sidebar up to date.
      router.refresh();
    } catch {
      if (!controller.signal.aborted) setError(UNREACHABLE);
    } finally {
      if (running.current === controller) {
        running.current = null;
        setStatus(null);
      }
    }
  }

  function change(id: string, next: Partial<ShownDraft>): void {
    setDrafts((current) => current.map((draft) => (draft.id === id ? { ...draft, ...next } : draft)));
  }
  async function addOne(draft: ShownDraft): Promise<void> {
    change(draft.id, { adding: true, error: undefined });
    const { id, ...input } = plain(draft);
    try {
      const { created, error } = await addDraftAction(slug, input);
      change(id, { adding: false, added: created, error: error && `Not added. ${error}` });
    } catch {
      change(id, { adding: false, error: "Plank could not be reached, so this may not have been added. Look for it on the board before you try again." });
    }
  }

  return {
    messages,
    drafts,
    pending,
    status,
    error,
    stopped,
    percent,
    adding,
    send: (text: string) => void run([...messages, { id: (nextId.current += 1), role: "user", text }]),
    /** Sends the last message again. */
    retry: () => void run(messages.slice(0, messages.findLastIndex(({ role }) => role === "user") + 1)),
    stop() {
      running.current?.abort();
      running.current = null;
      setStatus(null);
      setStopped(true);
    },
    change,
    canRestore: replaced.length > 0,
    restore() {
      setDrafts((current) => [...current.filter((draft) => draft.added), ...replaced]);
      setReplaced([]);
    },
    discard: (id: string) => setDrafts((current) => current.filter((draft) => draft.id !== id)),
    add: (chosen: ShownDraft[]) =>
      startAdding(async () => {
        // Bringing earlier drafts back now could add one twice.
        setReplaced([]);
        // In order, so that they reach the board in the order shown.
        for (const draft of chosen) await addOne(draft);
      }),
    clear() {
      setMessages([]);
      setDrafts([]);
      setReplaced([]);
      setError(null);
      setStopped(false);
    },
  };
}
