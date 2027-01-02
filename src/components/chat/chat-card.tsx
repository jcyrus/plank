"use client";

import {
  BookOpenIcon,
  Maximize2Icon,
  MessageSquarePlusIcon,
  Minimize2Icon,
  MinusIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBoard } from "@/components/board/board-context";
import { BoardMemoryEditor } from "@/components/board/board-memory-editor";
import { Button, buttonVariants } from "@/components/ui/button";
import type { BoardMemoryData, ChatOffer } from "@/lib/drafts";
import { cn } from "@/lib/utils";
import { Conversation, type Start } from "./conversation";
import { type DraftBoard, DraftBoardContext } from "./draft-board";
import { useChat } from "./use-chat";

interface Props {
  offer: ChatOffer;
  boardMemory: BoardMemoryData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const STARTS: Start[] = [
  ["Turn notes into tasks", "Paste meeting notes or an email", "Turn these notes into tasks:\n\n"],
  ["Break down a feature", "Split one idea into small tasks", "Break this feature down into small tasks: "],
  ["Write a bug report", "Say what went wrong", "Write a bug report. What went wrong: "],
];
const HINTS = ["Describe the work", "Ask for a change, or describe more tasks"] as const;

/** A chat that floats over the board and drafts tasks for it. Minimising it keeps the conversation. */
export function ChatCard({ offer, boardMemory, open, onOpenChange }: Props) {
  const { slug, boardId, boardKey, columns, labels, people, cards, openTask } = useBoard();
  const [savedMemory, setSavedMemory] = useState(boardMemory);
  const [memoryView, setShowMemory] = useState<boolean | null>(null);
  const showMemory = memoryView === true;
  const memory = boardMemory.version >= savedMemory.version ? boardMemory : savedMemory;
  const chat = useChat(slug, boardKey, { boardId, onMemorySaved: setSavedMemory });
  const [large, setLarge] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  const running = chat.status !== null;
  const hasMemory = memory.content.trim().length > 0;
  const draftBoard = useMemo<DraftBoard>(
    () => ({
      slug,
      boardId,
      boardKey,
      columns,
      labels,
      people,
      openTask: (number, event) => {
        const card = cards.find((one) => one.number === number);
        if (card) openTask(card, event);
      },
    }),
    [slug, boardId, boardKey, columns, labels, people, cards, openTask],
  );

  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    if (open) field.current?.focus();
    else button.current?.focus();
  }, [open]);

  const launcher = !open && (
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

  if (!open && memoryView === null) return launcher || null;
  return (
    <DraftBoardContext value={draftBoard}>
      {launcher}
      <section
        hidden={!open}
        role="dialog"
        aria-label="Create with AI"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          event.stopPropagation();
          onOpenChange(false);
        }}
        className={cn(
          "fixed z-40 [&[hidden]]:hidden flex flex-col overflow-hidden border border-border bg-popover text-[13.5px] text-popover-foreground shadow-[0_24px_60px_rgba(15,23,42,0.2)] max-md:inset-0 md:right-4 md:bottom-4 md:rounded-2xl dark:shadow-[0_24px_64px_rgba(0,0,0,0.6)]",
          large
            ? "md:h-[calc(100dvh-2rem)] md:w-[min(44rem,calc(100vw-2rem))]"
            : "md:h-[min(40rem,calc(100dvh-2rem))] md:w-[25.5rem]",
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
            {hasMemory && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
          </Button>
          {!showMemory && chat.messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={chat.working}
              onClick={() => {
                chat.clear();
                field.current?.focus();
              }}
            >
              New chat
            </Button>
          )}
          <Link
            href={`/w/${slug}/b/${boardKey}/chat${chat.chatId ? `?c=${chat.chatId}` : ""}`}
            aria-label="Open in Chat"
            title="Open in Chat"
            className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "text-muted-foreground")}
          >
            <SquareArrowOutUpRightIcon />
          </Link>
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
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label="Minimise"
            title="Minimise (Esc)"
            onClick={() => onOpenChange(false)}
          >
            <MinusIcon />
          </Button>
        </header>

        {memoryView !== null && (
          <div className={showMemory ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <BoardMemoryEditor
              slug={slug}
              boardId={boardId}
              offer={offer}
              initial={memory}
              compact
              onSaved={setSavedMemory}
              onClose={() => setShowMemory(false)}
            />
          </div>
        )}
        {!showMemory && open && (
          <Conversation
            memory={memory}
            chat={chat}
            offer={offer}
            field={field}
            hints={HINTS}
            starts={STARTS}
            intro={
              <div className="grid gap-1">
                <p className="font-semibold">What needs doing?</p>
                <p className="text-muted-foreground">
                  Describe it or paste notes, and AI drafts the tasks. You review each one before it reaches the board.
                </p>
              </div>
            }
            more={
              !hasMemory && (
                <button
                  type="button"
                  onClick={() => setShowMemory(true)}
                  className="justify-self-start text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Add board memory to teach AI about this board
                </button>
              )
            }
          />
        )}
      </section>
    </DraftBoardContext>
  );
}
