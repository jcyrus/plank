"use client";

import { ArrowUpIcon, BookOpenIcon, Maximize2Icon, MessageSquarePlusIcon, Minimize2Icon, MinusIcon, PlusIcon, SquareIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useBoard } from "@/components/board/board-context";
import { BoardMemoryEditor } from "@/components/board/board-memory-editor";
import { Button } from "@/components/ui/button";
import { type BoardMemoryData, MAX_MESSAGE } from "@/lib/drafts";
import { cn } from "@/lib/utils";
import { DraftCard } from "./draft-card";
import { MemorySuggestionCard } from "./memory-suggestion-card";
import { useChat } from "./use-chat";

/** What the board needs to offer the chat. */
export interface ChatOffer {
  /** Who receives what people type, such as Anthropic. */
  service: string;
  /** Used of the person's monthly allowance. */
  percent: number;
  instanceFull: boolean;
  /** When allowances start again, such as 1 January. */
  resets: string;
}
interface Props {
  offer: ChatOffer;
  boardMemory: BoardMemoryData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const STARTS = [
  ["Turn notes into tasks", "Paste meeting notes or an email", "Turn these notes into tasks:\n\n"],
  ["Break down a feature", "Split one idea into small tasks", "Break this feature down into small tasks: "],
  ["Write a bug report", "Say what went wrong", "Write a bug report. What went wrong: "],
] as const;

/** A chat that floats over the board and drafts tasks for it. Minimising it keeps the conversation. */
export function ChatCard({ offer, boardMemory, open, onOpenChange }: Props) {
  const { slug, boardId, boardKey, columns } = useBoard();
  const [savedMemory, setSavedMemory] = useState(boardMemory);
  const [showMemory, setShowMemory] = useState(false);
  const memory = boardMemory.version >= savedMemory.version ? boardMemory : savedMemory;
  const chat = useChat(slug, boardKey, {
    boardId,
    onMemorySaved: (next) => setSavedMemory(next),
  });
  const [text, setText] = useState("");
  const [large, setLarge] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(open);

  const percent = chat.percent ?? offer.percent;
  const full = percent >= 100 || offer.instanceFull;
  const running = chat.status !== null;
  const busy = running || chat.adding || chat.savingMemory;
  const hasMemory = memory.content.trim().length > 0;
  const tooLong = text.trim().length > MAX_MESSAGE;
  const lastReply = chat.messages.findLastIndex(({ role }) => role === "assistant");

  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    if (open) field.current?.focus();
    else button.current?.focus();
  }, [open]);
  // The newest message goes to the top, with its drafts below it.
  const count = chat.messages.length;
  useEffect(() => {
    const newest = [...(conversation.current?.querySelectorAll<HTMLElement>("[data-message]") ?? [])].at(-1);
    if (newest && conversation.current) conversation.current.scrollTop = newest.offsetTop - 12;
  }, [count]);

  function send(): void {
    const message = text.trim();
    if (!message || busy || full || tooLong) return;
    setText("");
    chat.send(message);
    field.current?.focus();
  }
  function startOver(): void {
    if (chat.pending.length && !window.confirm("Start a new chat? Drafts you have not added will be lost.")) return;
    chat.clear();
    field.current?.focus();
  }

  if (!open) {
    return (
      <Button
        ref={button}
        data-chat=""
        size="lg"
        title="Create with AI (A)"
        onClick={() => onOpenChange(true)}
        className="fixed right-4 bottom-4 z-30 rounded-full px-4 shadow-[0_8px_24px_rgba(15,23,42,0.18)] group-has-data-bulk-bar/board:hidden"
      >
        <MessageSquarePlusIcon />
        {running ? "Drafting" : chat.pending.length ? "Continue drafts" : "Create with AI"}
      </Button>
    );
  }

  const drafts = chat.drafts.length > 0 && (
    <div key="drafts" className="grid gap-2.5">
      <ul aria-label="Drafts" className="divide-y divide-border/70 rounded-xl border border-border/80 bg-card">
        {chat.drafts.map((draft) => (
          <DraftCard
            key={draft.id}
            draft={draft}
            busy={busy}
            onChange={(next) => chat.change(draft.id, next)}
            onAdd={() => chat.add([draft])}
            onDiscard={() => {
              chat.discard(draft.id);
              // The button that was pressed goes away.
              field.current?.focus();
            }}
          />
        ))}
      </ul>
      {chat.canRestore && (
        <Button variant="ghost" size="sm" className="justify-self-start text-muted-foreground" disabled={busy} onClick={chat.restore}>
          <Undo2Icon /> Bring back the earlier drafts
        </Button>
      )}
      {chat.pending.length > 1 && (
        <Button
          variant="outline"
          disabled={busy || chat.pending.some(({ title, columnId }) => !title.trim() || !columns.some(({ id }) => id === columnId))}
          onClick={() => chat.add(chat.pending)}
        >
          <PlusIcon /> Add all {chat.pending.length} to the board
        </Button>
      )}
    </div>
  );

  return (
    <section
      role="dialog"
      aria-label="Create with AI"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        onOpenChange(false);
      }}
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden border border-border bg-popover text-[13.5px] text-popover-foreground shadow-[0_24px_60px_rgba(15,23,42,0.2)] max-md:inset-0 md:right-4 md:bottom-4 md:rounded-2xl dark:shadow-[0_24px_64px_rgba(0,0,0,0.6)]",
        large ? "md:h-[calc(100dvh-2rem)] md:w-[min(44rem,calc(100vw-2rem))]" : "md:h-[min(40rem,calc(100dvh-2rem))] md:w-[25.5rem]",
      )}
    >
      <header className="flex items-center gap-1 border-b border-border/80 py-2.5 pr-2.5 pl-4">
        <h2 className="mr-auto truncate">Create with AI</h2>
        <Button
          variant={showMemory ? "secondary" : "ghost"}
          size="sm"
          className={cn("relative gap-1.5 text-muted-foreground", showMemory && "text-foreground")}
          aria-label="Board memory"
          aria-pressed={showMemory}
          title="Board memory"
          onClick={() => setShowMemory(!showMemory)}
        >
          <BookOpenIcon className="size-3.5" />
          <span className="max-sm:sr-only">Memory</span>
          {hasMemory && (
            <span aria-hidden className="size-1.5 rounded-full bg-primary" />
          )}
        </Button>
        {!showMemory && chat.messages.length > 0 && (
          <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={busy} onClick={startOver}>
            New chat
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground max-md:hidden"
          aria-label={large ? "Make smaller" : "Make larger"}
          title={large ? "Make smaller" : "Make larger"}
          onClick={() => setLarge(!large)}
        >
          {large ? <Minimize2Icon /> : <Maximize2Icon />}
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Minimise" title="Minimise (Esc)" onClick={() => onOpenChange(false)}>
          <MinusIcon />
        </Button>
      </header>

      {showMemory ? (
        <BoardMemoryEditor
          slug={slug}
          boardId={boardId}
          initial={memory}
          compact
          onSaved={setSavedMemory}
          onClose={() => setShowMemory(false)}
        />
      ) : (
        <>
          <div ref={conversation} className="plank-scroll relative grid flex-1 content-start gap-4 overflow-y-auto px-4 py-4">
            {!chat.messages.length && !full && (
              <>
                <div className="grid gap-1">
                  <p className="font-semibold">What needs doing?</p>
                  <p className="text-muted-foreground">Describe it or paste notes, and AI drafts the tasks. You review each one before it reaches the board.</p>
                </div>
                <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
                  {STARTS.map(([name, hint, start]) => (
                    <li key={name}>
                      <button
                        type="button"
                        className="grid w-full gap-0.5 px-3.5 py-2.5 text-left -outline-offset-2 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => {
                          setText(start);
                          field.current?.focus();
                        }}
                      >
                        <span className="font-medium">{name}</span>
                        <span className="text-[12.5px] text-muted-foreground">{hint}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!hasMemory && (
                  <button
                    type="button"
                    onClick={() => setShowMemory(true)}
                    className="justify-self-start text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Add board memory to teach AI about this board
                  </button>
                )}
              </>
            )}
            {chat.messages.map(({ id, role, text }, index) => [
              <p
                key={id}
                data-message=""
                className={cn("wrap-anywhere whitespace-pre-wrap", role === "user" && "ml-8 justify-self-end rounded-2xl rounded-br-md bg-secondary px-3.5 py-2")}
              >
                <span className="sr-only">{role === "user" ? "You: " : "AI: "}</span>
                {text}
              </p>,
              index === (lastReply < 0 ? chat.messages.length - 1 : lastReply) && drafts,
            ])}
            <MemorySuggestionCard
              suggestions={chat.memorySuggestions}
              busy={busy}
              onChange={chat.changeMemory}
              onSave={chat.saveMemory}
              onDismiss={chat.dismissMemory}
            />
            <p role="status" className="flex items-center gap-2 text-muted-foreground empty:hidden">
              {running && <span aria-hidden className="size-2 animate-pulse rounded-full bg-primary" />}
              {chat.status ?? (chat.stopped ? "Stopped." : null)}
              {!running && !chat.stopped && !chat.error && lastReply >= 0 && (
                <span className="sr-only">
                  {chat.messages[lastReply]!.text} {chat.pending.length > 0 && `Drafts to review: ${chat.pending.length}.`}
                </span>
              )}
            </p>
            {chat.error && (
              <div role="alert" className="grid justify-items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/[0.08] px-3.5 py-3 text-destructive">
                {chat.error}
                <Button variant="outline" size="sm" className="text-foreground" disabled={busy} onClick={chat.retry}>
                  Try again
                </Button>
              </div>
            )}
            {full && (
              <p className="rounded-xl bg-foreground/[0.05] px-3.5 py-3">
                <strong className="font-semibold">
                  {percent >= 100 ? "You have used this month's AI allowance." : "This Plank has used its AI allowance for the month."}
                </strong>{" "}
                It starts again on {offer.resets}. Until then you can add tasks yourself, or from your own connected assistant.
              </p>
            )}
          </div>

          <form
            className="grid gap-2 border-t border-border/80 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            {tooLong && (
              <p role="alert" className="text-[12.5px] text-destructive">
                This is {text.trim().length.toLocaleString("en-GB")} characters. Send at most {MAX_MESSAGE.toLocaleString("en-GB")} at a time.
              </p>
            )}
            <div className="rounded-xl border border-input bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
              <textarea
                ref={field}
                aria-label="Message"
                rows={3}
                aria-invalid={tooLong || undefined}
                value={text}
                disabled={full}
                placeholder={full ? `Available again on ${offer.resets}` : chat.messages.length ? "Ask for a change, or describe more tasks" : "Describe the work"}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  send();
                }}
                className="plank-scroll block max-h-48 w-full resize-none bg-transparent px-3 pt-2.5 outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed max-md:text-base"
              />
              <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
                <span className="min-w-0 flex-1 text-[11.5px] text-muted-foreground">Sent to {offer.service}. Plank does not save chats.</span>
                {running ? (
                  <Button type="button" size="icon-sm" aria-label="Stop" title="Stop" onClick={chat.stop}>
                    <SquareIcon className="size-3 fill-current" />
                  </Button>
                ) : (
                  <Button type="submit" size="icon-sm" aria-label="Send" title="Send (Enter)" disabled={busy || full || tooLong || !text.trim()}>
                    <ArrowUpIcon />
                  </Button>
                )}
              </div>
            </div>
            <Link href={`/w/${slug}/assistants`} className="justify-self-start text-[11.5px] text-muted-foreground tabular-nums underline-offset-4 hover:underline">
              {percent}% of your monthly allowance used
            </Link>
          </form>
        </>
      )}
    </section>
  );
}
