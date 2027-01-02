"use client";

import { ArrowUpIcon, FileTextIcon, PlusIcon, SquareIcon, SquareKanbanIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { lazy, type ReactNode, type RefObject, Suspense, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { type ChatOffer, MAX_MESSAGE, type Source } from "@/lib/drafts";
import { taskPath } from "@/lib/task-link";
import { cn } from "@/lib/utils";
import { useDraftBoard } from "./draft-board";
import { DraftCard } from "./draft-card";
import { MemorySuggestionCard } from "./memory-suggestion-card";
import type { Chat, ChatMessage } from "./use-chat";

const ReplyMarkdown = lazy(() => import("./reply-markdown"));

export type Start = readonly [name: string, hint: string, text: string];

interface Props {
  memory?: import("@/lib/drafts").BoardMemoryData;
  chat: Chat;
  /** Null once chat is off, which leaves what was said before. */
  offer: ChatOffer | null;
  /** Shown above the ideas while nothing has been said. */
  intro: ReactNode;
  starts: readonly Start[];
  /** Shown below the ideas. */
  more?: ReactNode;
  /** What to write, before and after the first message. */
  hints: readonly [string, string];
  field: RefObject<HTMLTextAreaElement | null>;
  /** Keeps lines short enough to read on a wide page. */
  column?: string;
}

/** What was said, the drafts and suggestions that came of it, and the box to write in. */
export function Conversation({ memory, chat, offer, intro, starts, more, hints, field, column }: Props) {
  const { columns } = useDraftBoard();
  const { text, setText } = chat;
  const scroller = useRef<HTMLDivElement>(null);

  const percent = chat.percent ?? offer?.percent ?? 0;
  const full = offer !== null && (percent >= 100 || offer.instanceFull);
  const closed = full || offer === null;
  const running = chat.status !== null;
  const busy = running || chat.adding || chat.savingMemory;
  const tooLong = text.trim().length > MAX_MESSAGE;
  const lastReply = chat.messages.findLastIndex(({ role }) => role === "assistant");

  // The newest message goes to the top, with its drafts below it.
  const count = chat.messages.length;
  useEffect(() => {
    const newest = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-message]") ?? [])].at(-1);
    if (newest && scroller.current) scroller.current.scrollTop = newest.offsetTop - 12;
  }, [count]);

  function send(): void {
    const message = text.trim();
    if (!message || busy || closed || tooLong) return;
    setText("");
    chat.send(message);
    field.current?.focus();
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
            only={chat.pending.length < 2}
            onAdd={() => chat.add([draft])}
            onDiscard={() => {
              chat.discard(draft.id);
              // The button that was pressed goes away.
              field.current?.focus();
            }}
          />
        ))}
      </ul>
      {chat.notKept && (
        <p role="alert" className="text-[12.5px] text-destructive">
          Your last change to these drafts is not saved. {chat.notKept}
        </p>
      )}
      {chat.canRestore && (
        <Button variant="ghost" size="sm" className="justify-self-start text-muted-foreground" disabled={busy} onClick={chat.restore}>
          <Undo2Icon /> Bring back the earlier drafts
        </Button>
      )}
      {chat.pending.length > 1 && (
        <Button
          disabled={busy || chat.pending.some(({ title, columnId }) => !title.trim() || !columns.some(({ id }) => id === columnId))}
          onClick={() => chat.add(chat.pending)}
        >
          <PlusIcon /> Add all {chat.pending.length} to the board
        </Button>
      )}
    </div>
  );

  return (
    <>
      <div ref={scroller} className="plank-scroll relative flex-1 overflow-y-auto px-4 py-4">
        <div className={cn("grid content-start gap-4", column)}>
          {!count && !closed && (
            <>
              {intro}
              <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
                {starts.map(([name, hint, start]) => (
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
              {more}
            </>
          )}
          {chat.messages.map((message, index) => [
            <Message key={message.id} message={message} />,
            index === (lastReply < 0 ? count - 1 : lastReply) && drafts,
          ])}
          <MemorySuggestionCard memory={memory}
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
          {chat.stopped && !running && !closed && (
            <Button variant="outline" size="sm" className="justify-self-start" disabled={busy} onClick={chat.retry}>
              Try again
            </Button>
          )}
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
          {!offer && <p className="rounded-xl bg-foreground/[0.05] px-3.5 py-3">Chat is turned off here. You can still read and delete your earlier chats.</p>}
        </div>
      </div>

      {offer && (
        <form
          className="border-t border-border/80 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <div className={cn("grid gap-2", column)}>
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
                placeholder={full ? `Available again on ${offer.resets}` : hints[count ? 1 : 0]}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  send();
                }}
                className="plank-scroll block max-h-48 w-full resize-none bg-transparent px-3 pt-2.5 outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed max-md:text-base"
              />
              <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
                <span className="min-w-0 flex-1 text-[11.5px] text-muted-foreground">Sent to {offer.service}. Saved in Plank for you only.</span>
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
            {percent >= NEARLY_USED && <AllowanceLink percent={percent} />}
          </div>
        </form>
      )}
    </>
  );
}

/** From here on, the allowance is worth a mention while writing. Until then the sidebar shows it. */
const NEARLY_USED = 80;

function AllowanceLink({ percent }: { percent: number }) {
  const { slug } = useDraftBoard();
  return (
    <Link href={`/w/${slug}/assistants`} className="touch-target relative justify-self-start py-1 text-[11.5px] text-muted-foreground tabular-nums underline-offset-4 hover:underline">
      {percent}% of your monthly allowance used
    </Link>
  );
}

function Message({ message: { role, text, sources } }: { message: ChatMessage }) {
  if (role === "user") {
    return (
      <p data-message="" className="ml-8 justify-self-end rounded-2xl rounded-br-md bg-secondary px-3.5 py-2 wrap-anywhere whitespace-pre-wrap">
        <span className="sr-only">You: </span>
        {text}
      </p>
    );
  }
  return (
    <div data-message="" className="grid min-w-0 gap-2.5">
      <span className="sr-only">AI: </span>
      <div className="markdown min-w-0">
        {/* The text itself, until what draws it has loaded. */}
        <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
          <ReplyMarkdown>{text}</ReplyMarkdown>
        </Suspense>
      </div>
      {sources.length > 0 && <Sources sources={sources} />}
    </div>
  );
}

/** What was read for an answer, as the server recorded it. */
function Sources({ sources }: { sources: Source[] }) {
  const { slug, boardKey } = useDraftBoard();
  return (
    <ul aria-label="Read for this answer" className="flex flex-wrap items-center gap-1.5 text-[12px]">
      <li aria-hidden className="text-muted-foreground">
        Read
      </li>
      {sources.map((source) => {
        const Icon = source.kind === "task" ? SquareKanbanIcon : FileTextIcon;
        return (
          <li key={source.kind === "task" ? source.key : source.id} className="min-w-0">
            <Link
              href={source.kind === "task" ? taskPath(slug, boardKey, source.number) : `/w/${slug}/b/${boardKey}/docs/${source.id}`}
              className="touch-target relative flex max-w-64 items-center gap-1.5 rounded-full border border-border/80 bg-card px-2.5 py-1 outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              {source.kind === "task" && <span className="shrink-0 font-mono text-[11px]">{source.key}</span>}
              <span className="truncate">{source.title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
