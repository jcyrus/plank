"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { appendBoardMemoryAction } from "@/app/w/[slug]/b/actions";
import { addDraftAction, keepSuggestionsAction } from "@/app/w/[slug]/chat/actions";
import type { BoardMemoryData, ChatEvent, ChatInput, Draft, SavedChat, SavedDraft, SavedMessage, SavedSuggestion } from "@/lib/drafts";
import { onLeave } from "@/lib/leave";

export type ChatMessage = Omit<SavedMessage, "complete">;
export type ShownDraft = SavedDraft & { adding?: boolean; error?: string };
export type ShownMemorySuggestion = SavedSuggestion & { saving?: boolean; error?: string };

interface Options {
  boardId: string;
  /** A chat to go on with. Only read at first. */
  saved?: SavedChat | null;
  /** Called once a new chat has been saved. */
  onSaved?: (id: string) => void;
  onMemorySaved?: (memory: BoardMemoryData) => void;
}

const UNREACHABLE = "Plank could not be reached. Your message is kept. Check your connection and try again.";
/** Long enough to type a word. */
const KEEP_AFTER = 700;

/** The reader's own date, not the server's. */
function today(): string {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}

/** What was typed but not sent, by chat, until the tab is closed or reloaded. Signing out does that too. */
const unsent = new Map<string, string>();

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

/** Sends a message and calls `on` for each event. Throws if the connection fails part-way. */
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
      complete ||= event.type === "done" || event.type === "error" || event.type === "drafts" || event.type === "memory";
      on(event);
    }
  }
  if (!complete) throw new Error("The answer was cut off");
}

/** One conversation about one board. The server saves it as it goes. */
export function useChat(slug: string, board: string, { boardId, saved, onSaved, onMemorySaved }: Options) {
  const router = useRouter();
  const [chatId, setChatId] = useState(saved?.id ?? null);
  /** What is being written, kept while the chat is out of sight. */
  const textKey = (chat: string | null) => [slug, board, chat ?? "new"].join("/");
  const [text, showText] = useState(() => unsent.get(textKey(saved?.id ?? null)) ?? "");
  /** The chat that is open now, for what happens after an answer began. */
  const openChat = useRef(saved?.id ?? null);
  const latestText = useRef(text);
  function setText(next: string, chat = openChat.current): void {
    latestText.current = next;
    showText(next);
    if (next) unsent.set(textKey(chat), next);
    else unsent.delete(textKey(chat));
  }
  const [messages, setMessages] = useState<ChatMessage[]>(() => saved?.messages.map(({ id, role, text, sources }) => ({ id, role, text, sources })) ?? []);
  const [drafts, setDrafts] = useState<ShownDraft[]>(saved?.drafts ?? []);
  const [memorySuggestions, setMemorySuggestions] = useState<ShownMemorySuggestion[]>(saved?.memory ?? []);
  /** The drafts the last answer replaced, edits by hand included. */
  const [replaced, setReplaced] = useState<ShownDraft[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(() => {
    const last = saved?.messages.at(-1);
    return last !== undefined && (last.role === "user" || !last.complete);
  });
  const [percent, setPercent] = useState<number | null>(null);
  const [adding, startAdding] = useTransition();
  const [savingMemory, startSavingMemory] = useTransition();
  /** IDs of drafts and suggestions changed by hand since the server last heard. */
  const [edited, setEdited] = useState<readonly string[]>([]);
  const [notKept, setNotKept] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  /** The server has not confirmed that it saved the last question. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const pending = drafts.filter(waiting);

  useEffect(() => () => running.current?.abort(), []);

  const working = status !== null || adding || savingMemory || edited.length > 0;
  // Not `working`: that lasts until the page has been refreshed, long after the screen says that a draft was added.
  const unsaved =
    status !== null || edited.length > 0 || unconfirmed || drafts.some(({ adding }) => adding) || memorySuggestions.some(({ saving }) => saving);
  // A layout effect, so that it ends together with what the screen says.
  useLayoutEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    // Opening or closing a task on this board keeps the chat.
    const stop = onLeave(
      ({ pathname, search }) =>
        (pathname === window.location.pathname && (!pathname.endsWith("/chat") || search === window.location.search)) ||
        window.confirm("Leave this chat? A message, answer or change that is not saved yet would be lost."),
    );
    return () => {
      window.removeEventListener("beforeunload", warn);
      stop();
    };
  }, [unsaved]);

  const quiet = status === null && !adding && !savingMemory;
  useEffect(() => {
    if (!edited.length || !chatId || !quiet) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      const input = {
        chatId,
        drafts: drafts
          .filter((draft) => waiting(draft) && edited.includes(draft.id))
          .map((draft) => ({ ...plain(draft), similar: draft.similar, notes: draft.notes, fromContent: draft.fromContent })),
        memory: memorySuggestions.filter(({ id }) => edited.includes(id)).map(({ id, entry, reason, saved }) => ({ id, entry, reason, saved })),
        removed: edited.filter((id) => ![...drafts, ...memorySuggestions].some((one) => one.id === id)),
      };
      const result = await keepSuggestionsAction(slug, input).catch(() => ({ error: "Plank could not be reached." }));
      // A newer edit has its own turn coming.
      if (!current) return;
      setNotKept(result.error ?? null);
      setEdited([]);
    }, KEEP_AFTER);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [edited, chatId, quiet, drafts, memorySuggestions, slug]);

  async function run(conversation: ChatMessage[]): Promise<void> {
    const question = conversation.at(-1)!;
    const controller = new AbortController();
    running.current = controller;
    const reply: ChatMessage = { id: crypto.randomUUID(), role: "assistant", text: "", sources: [] };
    const show = (next: Partial<ChatMessage>) => {
      Object.assign(reply, next);
      setMessages([...conversation, { ...reply }]);
    };
    setMessages(conversation);
    setError(null);
    setStopped(false);
    setReplaced([]);
    setStatus("Thinking");
    setUnconfirmed(true);
    try {
      const input: ChatInput = { board, today: today(), chatId: chatId ?? undefined, messageId: question.id, message: question.text, drafts: pending.map(plain) };
      await request(slug, input, controller.signal, (event) => {
        if (controller.signal.aborted) return;
        if (event.type === "chat") {
          setUnconfirmed(false);
          if (!chatId && latestText.current) {
            // Typed since, and now part of this chat.
            unsent.delete(textKey(null));
            unsent.set(textKey(event.id), latestText.current);
          }
          openChat.current = event.id;
          setChatId(event.id);
          if (!chatId) onSaved?.(event.id);
        } else if (event.type === "status") setStatus(event.text);
        else if (event.type === "text") show({ text: reply.text + event.delta });
        else if (event.type === "sources") reply.sources = event.sources;
        else if (event.type === "drafts") {
          show({ text: event.message });
          setReplaced(pending);
          setDrafts((current) => [...current.filter((draft) => draft.added), ...event.drafts]);
        } else if (event.type === "memory") setMemorySuggestions((current) => [...current, ...event.suggestions]);
        else if (event.type === "error") setError(event.message);
        else if (event.type === "done") {
          setPercent(event.percent);
          // Shown once the answer is there, so that the list does not push it around.
          if (reply.sources.length && reply.text) show({});
        }
      });
    } catch {
      if (!controller.signal.aborted) setError(UNREACHABLE);
    } finally {
      if (running.current === controller) {
        running.current = null;
        setStatus(null);
      }
      // Brings the meter in the sidebar and the list of chats up to date, also after an answer that was stopped.
      router.refresh();
    }
  }
  const touch = (...ids: string[]) => setEdited((current) => [...new Set([...current, ...ids])]);

  function change(id: string, next: Partial<ShownDraft>): void {
    setDrafts((current) => current.map((draft) => (draft.id === id ? { ...draft, ...next } : draft)));
  }
  async function addOne(draft: ShownDraft, chat: string): Promise<void> {
    const { id, ...input } = plain(draft);
    try {
      const { created, error } = await addDraftAction(slug, { ...input, from: { chatId: chat, draftId: id } });
      change(id, { adding: false, added: created, error: error && `Not added. ${error}` });
    } catch {
      change(id, { adding: false, error: "Plank could not be reached. Try again: if it was added after all, it is not added twice." });
    }
  }

  function changeSuggestion(id: string, next: Partial<ShownMemorySuggestion>): void {
    setMemorySuggestions((current) => current.map((item) => (item.id === id ? { ...item, ...next } : item)));
  }
  function saveMemory(item: ShownMemorySuggestion, destination?: {index:number;version:number}): void {
    changeSuggestion(item.id, { saving: true, error: undefined });
    startSavingMemory(async () => {
      try {
        const result = await appendBoardMemoryAction(slug, { boardId, entry: item.entry, destination });
        if (result.error) return changeSuggestion(item.id, { saving: false, error: result.error });
        changeSuggestion(item.id, { saving: false, saved: true });
        touch(item.id);
        if (result.memory) onMemorySaved?.(result.memory);
        router.refresh();
      } catch {
        changeSuggestion(item.id, { saving: false, error: "Plank could not be reached. Nothing was saved." });
      }
    });
  }

  return {
    chatId,
    text,
    setText,
    messages,
    drafts,
    pending,
    memorySuggestions,
    status,
    error,
    /** The last message has no answer, or only the start of one. */
    stopped,
    percent,
    adding,
    savingMemory,
    notKept,
    /** Something is still being sent or saved. */
    working,
    send: (text: string) => void run([...messages, { id: crypto.randomUUID(), role: "user", text, sources: [] }]),
    /** Asks for an answer to the last message again. */
    retry() {
      const last = messages.findLastIndex(({ role }) => role === "user");
      // The server knows it by its ID, so it is not saved twice.
      if (last >= 0) void run(messages.slice(0, last + 1));
    },
    stop() {
      running.current?.abort();
      running.current = null;
      setStatus(null);
      setStopped(true);
    },
    change(id: string, next: Partial<ShownDraft>) {
      change(id, next);
      touch(id);
    },
    changeMemory(id: string, entry: string) {
      changeSuggestion(id, { entry, error: undefined });
      touch(id);
    },
    saveMemory,
    dismissMemory(id: string) {
      setMemorySuggestions((current) => current.filter((item) => item.id !== id));
      touch(id);
    },
    canRestore: replaced.length > 0,
    restore() {
      setDrafts((current) => [...current.filter((draft) => draft.added), ...replaced]);
      setReplaced([]);
      touch(...pending.map(({ id }) => id), ...replaced.map(({ id }) => id));
    },
    discard(id: string) {
      setDrafts((current) => current.filter((draft) => draft.id !== id));
      touch(id);
    },
    add(chosen: ShownDraft[]) {
      if (!chatId) return;
      // All at once, so that leaving is asked about until the last one is in.
      for (const { id } of chosen) change(id, { adding: true, error: undefined });
      startAdding(async () => {
        // Bringing earlier drafts back now could add one twice.
        setReplaced([]);
        // In order, so that they reach the board in the order shown.
        for (const draft of chosen) await addOne(draft, chatId);
      });
    },
    clear() {
      // What is being written goes along to the new chat.
      unsent.delete(textKey(openChat.current));
      openChat.current = null;
      setText(latestText.current);
      setChatId(null);
      setUnconfirmed(false);
      setMessages([]);
      setDrafts([]);
      setMemorySuggestions([]);
      setReplaced([]);
      setError(null);
      setStopped(false);
      setEdited([]);
      setNotKept(null);
    },
  };
}
export type Chat = ReturnType<typeof useChat>;
