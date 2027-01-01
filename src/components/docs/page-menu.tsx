"use client";

import { ArchiveIcon, ArrowDownIcon, ArrowUpIcon, EllipsisIcon, FilePlusIcon, FolderInputIcon, PencilIcon, Table2Icon, UsersIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { archivePageAction, movePageAction, renamePageAction, sharePageAction } from "@/app/w/[slug]/b/[key]/docs/actions";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMutation } from "@/hooks/use-mutation";
import type { ActionState } from "@/lib/action";
import { mayLeave } from "@/lib/leave";
import { childrenOf, depthOf, heightOf, MAX_DEPTH, outline, type PageSummary, subtreeOf } from "@/lib/page-tree";
import { cn } from "@/lib/utils";
import { useNewPage } from "./use-new-page";

interface Props {
  slug: string;
  boardId: string;
  boardKey: string;
  page: PageSummary;
  pages: PageSummary[];
  /** Called once a page inside this one exists, before it opens. */
  onAdded?: () => void;
  className?: string;
}

type Question = "rename" | "move" | "share" | "archive";

/** Everything that can be done to a page besides writing in it. */
export function PageMenu({ slug, boardId, boardKey, page, pages, onAdded, className }: Props) {
  const { mutate, error, dismiss } = useMutation();
  const newPage = useNewPage(slug, boardId, boardKey, onAdded);
  const [asking, setAsking] = useState<Question | null>(null);
  /** Counts questions, so each starts afresh. None is on the page until the first: there is a menu on every row. */
  const [asked, setAsked] = useState(0);
  const failure = error ?? newPage.error;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Options for ${page.title}`}
          className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "shrink-0 text-muted-foreground", className)}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <Items
            slug={slug}
            page={page}
            pages={pages}
            onAdd={(kind) => newPage.create({ parentId: page.id, kind })}
            onAsk={(what) => {
              setAsked((count) => count + 1);
              setAsking(what);
            }}
            onRun={mutate}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      {asked > 0 && <Questions key={asked} slug={slug} boardKey={boardKey} page={page} pages={pages} asking={asking} close={() => setAsking(null)} />}
      <AlertDialog
        open={!!failure}
        onOpenChange={(open) => {
          if (open) return;
          dismiss();
          newPage.dismiss();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>That did not work</AlertDialogTitle>
            <AlertDialogDescription>{failure}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface ItemsProps {
  slug: string;
  page: PageSummary;
  pages: PageSummary[];
  onAdd: (kind: PageSummary["kind"]) => void;
  onAsk: (what: Question) => void;
  /** For changes that need no answer first. */
  onRun: (action: () => Promise<ActionState>) => void;
}

/** Only on the page while the menu is open. */
function Items({ slug, page, pages, onAdd, onAsk, onRun }: ItemsProps) {
  const pageId = page.id;
  const siblings = childrenOf(pages, page.parentId);
  const at = siblings.findIndex((one) => one.id === pageId);
  return (
    <>
      {depthOf(pages, pageId) < MAX_DEPTH && (
        <>
          <DropdownMenuItem onClick={() => onAdd("doc")}>
            <FilePlusIcon /> Add a page inside
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onAdd("table")}>
            <Table2Icon /> Add a table inside
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuItem onClick={() => onAsk("rename")}>
        <PencilIcon /> Rename
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={at <= 0}
        onClick={() => onRun(() => movePageAction(slug, { pageId, parentId: page.parentId, aboveId: null, belowId: siblings[at - 1]!.id }))}
      >
        <ArrowUpIcon /> Move up
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={at < 0 || at === siblings.length - 1}
        onClick={() => onRun(() => movePageAction(slug, { pageId, parentId: page.parentId, aboveId: siblings[at + 1]!.id, belowId: null }))}
      >
        <ArrowDownIcon /> Move down
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => onAsk("move")}>
        <FolderInputIcon /> Move to
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => (page.shared ? onRun(() => sharePageAction(slug, { pageId, shared: false })) : onAsk("share"))}>
        <UsersIcon /> {page.shared ? "Stop sharing with guests" : "Share with guests"}
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onClick={() => onAsk("archive")}>
        <ArchiveIcon /> Archive
      </DropdownMenuItem>
    </>
  );
}

interface QuestionsProps {
  slug: string;
  boardKey: string;
  page: PageSummary;
  pages: PageSummary[];
  asking: Question | null;
  close: () => void;
}

function Questions({ slug, boardKey, page, pages, asking, close }: QuestionsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();
  const { mutate, pending, error } = useMutation();
  const [title, setTitle] = useState(page.title);
  const [parentId, setParentId] = useState(page.parentId ?? "");

  const pageId = page.id;
  const { inside, destinations } = useMemo(() => {
    const inside = new Set(subtreeOf(pages, pageId));
    const height = heightOf(pages, pageId);
    return { inside, destinations: outline(pages).filter((one) => !inside.has(one.id) && one.depth + height <= MAX_DEPTH) };
  }, [pages, pageId]);
  const below = inside.size - 1;

  function archive(): void {
    const docs = `/w/${slug}/b/${boardKey}/docs`;
    const open = pathname.slice(docs.length + 1);
    const leaving = inside.has(open);
    if (leaving && !mayLeave(docs)) return;
    mutate(() => archivePageAction(slug, { pageId }), {
      onSuccess: () => {
        close();
        if (leaving) router.push(docs);
      },
    });
  }

  const problem = error && (
    <p role="alert" className="text-destructive">
      {error}
    </p>
  );
  return (
    <>
      <Dialog open={asking === "rename"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogTitle>Rename page</DialogTitle>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              mutate(() => renamePageAction(slug, { pageId, title }), { onSuccess: close });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-title`}>Title</Label>
              <Input id={`${id}-title`} required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
            </div>
            {problem}
            <Button type="submit" className="justify-self-end" disabled={pending || !title.trim()}>
              Rename
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={asking === "move"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogTitle>Move {page.title}</DialogTitle>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (parentId === (page.parentId ?? "")) return close();
              mutate(() => movePageAction(slug, { pageId, parentId: parentId || null, aboveId: null, belowId: null }), { onSuccess: close });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-parent`}>Put it inside</Label>
              <NativeSelect id={`${id}-parent`} value={parentId} onChange={(event) => setParentId(event.target.value)}>
                <NativeSelectOption value="">Top level</NativeSelectOption>
                {destinations.map((one) => (
                  <NativeSelectOption key={one.id} value={one.id}>
                    {"\u2003".repeat(one.depth - 1)}
                    {one.title}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {below > 0 && <p className="text-xs text-muted-foreground">The pages inside it move along.</p>}
            </div>
            {problem}
            <Button type="submit" className="justify-self-end" disabled={pending}>
              Move
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={asking === "share"} onOpenChange={(open) => !open && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Share {page.title} with guests?</AlertDialogTitle>
            <AlertDialogDescription>
              Every guest on this board can read it, and later changes to it. {below > 0 && "The pages inside it stay internal. "}Guests cannot edit it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {problem}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button disabled={pending} onClick={() => mutate(() => sharePageAction(slug, { pageId, shared: true }), { onSuccess: close })}>
              Share page
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={asking === "archive"} onOpenChange={(open) => !open && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {page.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              {below > 0 && `The ${below === 1 ? "page" : `${below} pages`} inside it ${below === 1 ? "is" : "are"} archived too. `}
              You can restore it from Archived pages.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {problem}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={archive}>
              Archive page
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
