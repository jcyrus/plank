"use client";

import { EllipsisIcon, MessagesSquareIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useId, useMemo, useRef, useState } from "react";
import { deleteChatAction, renameChatAction } from "@/app/w/[slug]/chat/actions";
import { BoardHeader } from "@/components/board/board-header";
import { ErrorBanner } from "@/components/board/task-bits";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMutation } from "@/hooks/use-mutation";
import type { ChatOffer, ChatSummary, SavedChat } from "@/lib/drafts";
import { mayLeave } from "@/lib/leave";
import { cn } from "@/lib/utils";
import type { BoardColumn, BoardSummary, Label as BoardLabel, Person } from "@/services/boards";
import { Conversation, type Start } from "./conversation";
import { type DraftBoard, DraftBoardContext } from "./draft-board";
import { useChat } from "./use-chat";

interface Props {
  memory?: import("@/lib/drafts").BoardMemoryData;
  slug: string;
  board: BoardSummary;
  offer: ChatOffer | null;
  /** The person's own chats about this board. */
  chats: ChatSummary[];
  /** The one that was asked for. Null if it is gone, or is someone else's. */
  chat: SavedChat | null;
  requested: string | null;
  /** Different each time the server makes this page. */
  stamp: string;
  columns: BoardColumn[];
  labels: BoardLabel[];
  people: Person[];
  canEdit: boolean;
  isWorkspaceAdmin: boolean;
}

/** Copies of the page that were on screen before. */
const seen = new Set<string>();

/** A board's chats: the person's earlier ones in a list, with the open one beside it. */
export function ChatPage(props: Props) {
  const { slug, board, chats, chat, requested, stamp, offer } = props;
  const router = useRouter();
  const address = useSearchParams().get("c");
  /**
   * The thread on screen follows the address, which can change before the server has sent the chat. A new thread keeps
   * its `key` when it is saved and gets an ID, so nothing typed is lost.
   */
  const [thread, setThread] = useState({ key: 0, id: address, address, own: false });
  if (address !== thread.address) setThread(address === thread.id ? { ...thread, address } : { key: thread.key + 1, id: address, address, own: false });
  /** Back and forward can bring up an older copy of the page, without what was said or edited since. Never show that. */
  const [returning, setReturning] = useState(() => seen.has(stamp));
  useEffect(() => void seen.add(stamp), [stamp]);
  useEffect(() => {
    const onReturn = () => setReturning(true);
    window.addEventListener("popstate", onReturn);
    return () => window.removeEventListener("popstate", onReturn);
  }, []);
  useEffect(() => {
    if (!returning) return;
    startTransition(() => {
      router.refresh();
      // Applied together with what the refresh brings.
      setReturning(false);
    });
  }, [returning, router]);
  const ready = !returning && (thread.own || thread.id === null || thread.id === requested);
  const [listOpen, setListOpen] = useState(false);
  const base = `/w/${slug}/b/${board.key}/chat`;

  function startNew(): boolean {
    if (!mayLeave(`${base}?new`)) return false;
    setListOpen(false);
    setThread((current) => ({ ...current, key: current.key + 1, id: null, own: true }));
    // At once, without asking the server: someone may already be typing.
    if (address !== null) window.history.pushState(null, "", base);
    return true;
  }
  const list = (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-2">
      {offer && (
        <Button variant="outline" size="sm" className="justify-start" onClick={startNew}>
          <PlusIcon /> New chat
        </Button>
      )}
      {chats.length > 0 && (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
          {chats.map((one) => (
            <ChatRow
              key={one.id}
              slug={slug}
              href={`${base}?c=${one.id}`}
              chat={one}
              open={one.id === thread.id}
              onOpen={() => setListOpen(false)}
              onDeleting={() => one.id !== thread.id || startNew()}
            />
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="flex h-[calc(100dvh-5.25rem)] flex-col md:h-[calc(100dvh-2.5rem)]">
      <BoardHeader slug={slug} board={board} chat />
      <div className="grid min-h-0 flex-1 gap-3 pt-4 max-md:grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[14rem_minmax(0,1fr)] md:gap-6">
        <aside aria-label="Your chats" className="plank-scroll max-md:hidden md:-m-1 md:overflow-y-auto md:p-1">
          {list}
        </aside>
        <Button variant="outline" size="sm" className="justify-self-start md:hidden" onClick={() => setListOpen(true)}>
          <MessagesSquareIcon /> Chats
        </Button>
        <Sheet open={listOpen} onOpenChange={setListOpen}>
          <SheetContent side="left">
            <SheetHeader className="border-b pb-3.5">
              <SheetTitle>Your chats</SheetTitle>
            </SheetHeader>
            <div className="plank-scroll overflow-y-auto px-3 pb-6">{list}</div>
          </SheetContent>
        </Sheet>
        {ready ? (
          <Thread
            key={thread.key}
            {...props}
            chat={chat && chat.id === thread.id ? chat : null}
            missing={thread.id !== null && thread.id === requested && !chat}
            onSaved={(id) => {
              setThread((current) => ({ ...current, id, own: true }));
              // Takes effect without loading the page again.
              window.history.replaceState(null, "", `${base}?c=${id}`);
            }}
          />
        ) : (
          <p role="status" className="px-4 py-4 text-muted-foreground">
            Loading
          </p>
        )}
      </div>
    </div>
  );
}

const HINTS = ["Ask about this board", "Reply"] as const;

function Thread({ memory, slug, board, offer, chat: saved, missing, columns, labels, people, canEdit, isWorkspaceAdmin, onSaved }: Props & { missing: boolean; onSaved: (id: string) => void }) {
  const chat = useChat(slug, board.key, { boardId: board.id, saved, onSaved });
  const field = useRef<HTMLTextAreaElement>(null);
  const draftBoard = useMemo<DraftBoard>(
    () => ({ slug, boardId: board.id, boardKey: board.key, columns, labels, people }),
    [slug, board.id, board.key, columns, labels, people],
  );
  const starts: Start[] = [
    ["See where things stand", "A summary of the board", "Summarise where this board stands."],
    ["Find something", offer?.reads ? "In tasks or the knowledgebase" : "By the names of tasks", "What do we have on "],
    ...(canEdit ? [["Draft tasks", "From notes, an email or an idea", "Turn these notes into tasks:\n\n"] as const] : []),
  ];
  return (
    <DraftBoardContext value={draftBoard}>
      <section aria-label="Chat" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/50 text-[13.5px]">
        {/* A new chat has its own heading, in sight. */}
        {chat.messages.length > 0 && <h1 className="sr-only">{saved?.title ?? `Chat about ${board.name}`}</h1>}
        {missing && <p className="border-b border-border/80 px-4 py-3 text-muted-foreground">That chat was deleted, or belongs to someone else. You can start a new one here.</p>}
        <Conversation memory={memory}
          chat={chat}
          offer={offer}
          field={field}
          column="mx-auto w-full max-w-[44rem]"
          hints={HINTS}
          starts={starts}
          intro={
            <div className="grid gap-1 md:pt-[8dvh]">
              <h1 className="text-lg">Ask about {board.name}</h1>
              <p className="text-muted-foreground">
                {offer?.reads ? "AI sees board memory and can read this board's tasks, comments and knowledgebase, and lists what it read." : "AI sees board memory, the names and task titles on this board, but not what is written in tasks or the knowledgebase."}
                {canEdit && " It can draft tasks too, which you review first."}
              </p>
            </div>
          }
          more={
            offer &&
            !offer.reads &&
            isWorkspaceAdmin && (
              <Link href={`/w/${slug}/settings#ai`} className="justify-self-start text-[12.5px] text-muted-foreground underline underline-offset-4 hover:text-foreground">
                Let chat read tasks and the knowledgebase
              </Link>
            )
          }
        />
      </section>
    </DraftBoardContext>
  );
}

interface RowProps {
  slug: string;
  href: string;
  chat: ChatSummary;
  open: boolean;
  onOpen: () => void;
  /** Called before the chat is deleted. Returning false stops that. */
  onDeleting: () => boolean;
}

function ChatRow({ slug, href, chat, open, onOpen, onDeleting }: RowProps) {
  const id = useId();
  const { mutate, pending, error, dismiss } = useMutation();
  const [asking, setAsking] = useState<"rename" | "delete" | null>(null);
  const [title, setTitle] = useState(chat.title);
  return (
    <li className="group/row grid grid-cols-[minmax(0,1fr)]">
      <div className={cn("flex items-center rounded-[8px] transition-colors hover:bg-foreground/[0.045]", open && "bg-foreground/[0.07]")}>
        <Link
          href={href}
          aria-current={open ? "page" : undefined}
          onClick={onOpen}
          className="min-w-0 flex-1 truncate rounded-[8px] px-2.5 py-1.5 text-[13px] outline-none pointer-coarse:py-2.5 focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          {chat.title}
        </Link>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Options for ${chat.title}`}
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-sm" }),
              "shrink-0 text-muted-foreground md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100 md:aria-expanded:opacity-100",
            )}
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem
              onClick={() => {
                setTitle(chat.title);
                setAsking("rename");
              }}
            >
              <PencilIcon /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => setAsking("delete")}>
              <Trash2Icon /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {!asking && <ErrorBanner message={error} onDismiss={dismiss} />}
      <Dialog open={asking === "rename"} onOpenChange={(next) => !next && setAsking(null)}>
        <DialogContent>
          <DialogTitle>Rename chat</DialogTitle>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              mutate(() => renameChatAction(slug, { chatId: chat.id, title }), { onSuccess: () => setAsking(null) });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-title`}>Name</Label>
              <Input id={`${id}-title`} required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} />
            </div>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="justify-self-end" disabled={pending || !title.trim()}>
              Rename
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={asking === "delete"} onOpenChange={(next) => !next && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {chat.title}?</AlertDialogTitle>
            <AlertDialogDescription>The whole chat is deleted for good. Tasks that came from it stay on the board.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                if (!onDeleting()) return;
                setAsking(null);
                mutate(() => deleteChatAction(slug, { chatId: chat.id }));
              }}
            >
              Delete chat
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
