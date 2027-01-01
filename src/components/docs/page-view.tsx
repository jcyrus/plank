"use client";

import { ChevronRightIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, lazy, type ReactNode, Suspense, useActionState, useEffect, useRef, useState } from "react";
import { deletePageAction, renamePageAction, restorePageAction, savePageAction } from "@/app/w/[slug]/b/[key]/docs/actions";
import { type DescriptionHandle, PlainDescription } from "@/components/board/plain-description";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FormMessage, SubmitButton } from "@/components/common/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { useMutation } from "@/hooks/use-mutation";
import { useIsClient } from "@/hooks/use-is-client";
import { onLeave } from "@/lib/leave";
import { dropDraft, keepDraft, type PageDraft, readDraft } from "@/lib/page-draft";
import type { PageSummary } from "@/lib/page-tree";
import { cn } from "@/lib/utils";
import type { TableData } from "@/lib/page-table";
import type { PageDetail } from "@/services/pages";
import { PageMenu } from "./page-menu";
import { TableView } from "./table-view";

const loadEditor = () => import("@/components/board/description-editor");
/** Plain Markdown, should the rich editor not arrive. */
const Editor = lazy(() => loadEditor().catch(() => ({ default: PlainDescription })));
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

interface Props {
  slug: string;
  boardId: string;
  boardKey: string;
  page: PageDetail;
  /** What a table holds, and null for a document. */
  table: TableData | null;
  pages: PageSummary[];
  canEdit: boolean;
  isAdmin: boolean;
  /** For a page that was just added. */
  startEditing: boolean;
  rendered: ReactNode;
}

/** Starts from the page as it is now. */
const fresh = ({ title, body, version }: PageDetail): PageDraft => ({ title, body, base: { title, body, version } });

export function PageView({ slug, boardId, boardKey, page, table, pages, canEdit, isAdmin, startEditing, rendered }: Props) {
  const docs = `/w/${slug}/b/${boardKey}/docs`;
  const [editing, setEditing] = useState<PageDraft | null>(() => (startEditing && !table ? fresh(page) : null));
  /** A table is always open for editing, all but its title. */
  const [naming, setNaming] = useState(startEditing && table !== null);
  const isClient = useIsClient();
  /** Text left behind by the Back button or a closed editor. */
  const [kept, setKept] = useState<PageDraft | null>();
  if (isClient && kept === undefined) setKept(readDraft(page.id));
  const editButton = useRef<HTMLButtonElement>(null);
  const busy = editing !== null || naming;
  const wasBusy = useRef(busy);
  useEffect(() => {
    // Unless they have already moved on, as from a table's title into its cells.
    if (wasBusy.current && !busy && (document.activeElement ?? document.body) === document.body) editButton.current?.focus();
    wasBusy.current = busy;
  }, [busy]);

  function stop(): void {
    dropDraft(page.id);
    setKept(null);
    setEditing(null);
    setNaming(false);
    // So that a reload, or the address sent to someone, does not open the editor.
    window.history.replaceState(null, "", `${docs}/${page.id}`);
  }

  const above: PageSummary[] = [];
  for (let at = page.parentId; at; ) {
    const parent = pages.find(({ id }) => id === at);
    if (!parent || above.includes(parent)) break;
    above.unshift(parent);
    at = parent.parentId;
  }

  return (
    <article className={cn("grid w-full min-w-0 gap-4", !table && "max-w-3xl")}>
      {above.length > 0 && (
        <nav aria-label="Pages above this one" className="flex flex-wrap items-center gap-1 text-[12.5px] text-muted-foreground">
          {above.map(({ id, title }) => (
            <Fragment key={id}>
              <Link href={`${docs}/${id}`} className="max-w-48 truncate rounded-sm hover:text-foreground hover:underline">
                {title}
              </Link>
              <ChevronRightIcon aria-hidden className="size-3" />
            </Fragment>
          ))}
        </nav>
      )}
      {editing ? (
        <PageEditor slug={slug} page={page} start={editing} isNew={startEditing} rendered={rendered} onDone={stop} />
      ) : (
        <>
          <header className="grid gap-1.5">
            <div className="flex items-start gap-2">
              {naming ? <TableTitle slug={slug} page={page} isNew={startEditing} onDone={stop} /> : <h1 className="mr-auto min-w-0 text-2xl wrap-anywhere">{page.title}</h1>}
              {canEdit && !page.archived && !naming && (
                <>
                  <Button
                    ref={editButton}
                    variant="outline"
                    size="sm"
                    aria-label={table ? "Rename table" : "Edit page"}
                    onPointerEnter={() => !table && void loadEditor().catch(() => undefined)}
                    onClick={() => (table ? setNaming(true) : setEditing(kept ?? fresh(page)))}
                  >
                    {table ? "Rename" : "Edit"}
                  </Button>
                  <PageMenu slug={slug} boardId={boardId} boardKey={boardKey} page={page} pages={pages} />
                </>
              )}
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
              <span>
                Updated {day.format(page.updatedAt)}
                {page.updatedBy && ` by ${page.updatedBy}`}
              </span>
              {canEdit && page.shared && (
                <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.06] px-2 py-0.5 font-medium text-foreground">
                  <UsersIcon aria-hidden className="size-3" /> Shared with guests
                </span>
              )}
            </p>
          </header>
          {page.archived && <ArchivedNotice slug={slug} page={page} boardKey={boardKey} canEdit={canEdit} isAdmin={isAdmin} />}
          {kept && canEdit && !page.archived && (
            <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-column/40 px-3.5 py-2.5 text-[13px]">
              <p className="mr-auto">You have unsaved changes to this page.</p>
              <Button size="sm" onClick={() => setEditing(kept)}>
                Continue editing
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  dropDraft(page.id);
                  setKept(null);
                }}
              >
                Discard
              </Button>
            </div>
          )}
          {table ? (
            <TableView slug={slug} pageId={page.id} title={page.title} table={table} canEdit={canEdit && !page.archived} />
          ) : page.body.trim() ? (
            <div className="document">{rendered}</div>
          ) : (
            <p className="rounded-xl border border-dashed border-border/90 px-3.5 py-4 text-[13px] text-muted-foreground">This page is empty.</p>
          )}
        </>
      )}
    </article>
  );
}

/** A table's title as a field. Enter or leaving it saves, and Escape does not. */
function TableTitle({ slug, page, isNew, onDone }: { slug: string; page: PageDetail; isNew: boolean; onDone: () => void }) {
  const { mutate, pending, error } = useMutation();
  const [original] = useState(page.title);
  const [title, setTitle] = useState(original);
  function save(): void {
    if (pending) return;
    // Compared with what was here at first: someone else may have renamed it since, which should stand.
    if (!title.trim() || title.trim() === original) return onDone();
    mutate(() => renamePageAction(slug, { pageId: page.id, title }), { onSuccess: onDone });
  }
  return (
    <div className="grid flex-1 gap-1.5">
      <h1 className="sr-only">Rename table</h1>
      <Input
        autoFocus
        aria-label="Table title"
        maxLength={200}
        value={title}
        readOnly={pending}
        onFocus={(event) => isNew && event.target.select()}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Escape") onDone();
          else if (event.key === "Enter") save();
          else return;
          event.preventDefault();
        }}
        className="h-11 max-w-3xl text-lg font-semibold md:text-lg"
      />
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function PageEditor({ slug, page, start, isNew, rendered, onDone }: { slug: string; page: PageDetail; start: PageDraft; isNew: boolean; rendered: ReactNode; onDone: () => void }) {
  const { mutate, pending, error } = useMutation();
  const editor = useRef<DescriptionHandle>(null);
  const [title, setTitle] = useState(start.title);
  const [bodyDirty, setBodyDirty] = useState(false);
  /** The version these changes are to. */
  const [base, setBase] = useState(start.base);
  /** Their version as it was shown. Saving replaces this one only: a newer one has to be shown first. */
  const [theirs, setTheirs] = useState<{ page: PageDetail; rendered: ReactNode } | null>(null);
  const [refused, setRefused] = useState(false);
  const keeping = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [notice, setNotice] = useState("");
  const resumed = start.body !== start.base.body;
  const dirty = resumed || bodyDirty || title !== base.title;

  if (page.version !== base.version) {
    const sameText = page.body === base.body && title === base.title;
    if (refused) setTheirs({ page, rendered });
    // Only renamed, perhaps from the list beside this, while the title here was left alone. Nothing to settle.
    if (refused || (!theirs && sameText)) {
      setRefused(false);
      setBase({ title: page.title, body: page.body, version: page.version });
      if (title === base.title) setTitle(page.title);
    }
  }

  /** Waits for a pause, because reading a long text on every key press would be slow. */
  function keep(nextTitle: string): void {
    clearTimeout(keeping.current);
    keeping.current = setTimeout(() => keepDraft(page.id, { title: nextTitle, body: editor.current?.read() ?? start.body, base }), 400);
  }
  useEffect(() => () => clearTimeout(keeping.current), []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    const release = onLeave(({ pathname }) => {
      if (pathname === window.location.pathname) return true;
      if (!window.confirm("Leave this page? Your unsaved changes will be lost.")) return false;
      clearTimeout(keeping.current);
      dropDraft(page.id);
      return true;
    });
    return () => {
      window.removeEventListener("beforeunload", warn);
      release();
    };
  }, [dirty, page.id]);

  function save(): void {
    if (pending || !title.trim()) return;
    if (!dirty && !theirs) return finish();
    // Until the editor has loaded, only the title can have changed.
    const body = editor.current?.read() ?? start.body;
    mutate(() => savePageAction(slug, { pageId: page.id, title, body, version: base.version }), {
      onSuccess: (state) => (state.conflict ? setRefused(true) : finish()),
    });
  }
  function finish(): void {
    clearTimeout(keeping.current);
    onDone();
  }

  return (
    <section aria-label="Edit page" className="grid gap-3" data-saving={pending || undefined}>
      <h1 className="sr-only">Edit page</h1>
      {theirs && (
        <div role="alert" className="grid gap-2 rounded-xl border border-destructive/40 p-3.5">
          <p className="text-destructive">Someone else changed this page while you were editing, so yours is not saved. This is theirs:</p>
          <div className="grid max-h-60 gap-2 overflow-y-auto rounded-md bg-muted p-3">
            <p className="font-semibold">{theirs.page.title}</p>
            {theirs.page.body.trim() ? theirs.rendered : "They cleared the text."}
          </div>
          <p>Copy anything you need into your text below, then save it over theirs, or cancel to keep theirs.</p>
        </div>
      )}
      <Input
        autoFocus={isNew}
        aria-label="Page title"
        maxLength={200}
        value={title}
        disabled={pending}
        onFocus={(event) => isNew && !dirty && event.target.select()}
        onChange={(event) => {
          setTitle(event.target.value);
          keep(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          save();
        }}
        className="h-11 text-lg font-semibold md:text-lg"
      />
      <div inert={pending} className="document">
        <Suspense
          fallback={
            <Loading label="Loading editor" className="grid min-h-64 content-start gap-3 rounded-lg border border-input p-3">
              <Skeleton className="h-3.5 w-11/12" />
              <Skeleton className="h-3.5 w-2/3" />
            </Loading>
          }
        >
          <Editor
            label="Page text"
            placeholder="Write something, or type / for headings, lists and tables"
            autoFocus={!isNew}
            pasteImages={(data) => {
              const image = Array.from(data?.files ?? []).some(({ type }) => type.startsWith("image/"));
              // Copied text can carry a picture of itself along.
              if (!image || data?.types.includes("text/plain")) return null;
              setNotice("Pages cannot hold images yet. Attach the image to a task and link to it instead.");
              return [];
            }}
            imageSource={() => undefined}
            initial={start.body}
            people={[]}
            onMention={() => undefined}
            onDirty={(changed) => {
              setBodyDirty(changed);
              keep(title);
            }}
            onSave={save}
            handle={editor}
          />
        </Suspense>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={pending || !title.trim()} onClick={save}>
          {theirs ? "Replace theirs with mine" : "Save page"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => {
            if (!dirty || window.confirm("Discard your unsaved changes?")) finish();
          }}
        >
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ArchivedNotice({ slug, page, boardKey, canEdit, isAdmin }: { slug: string; page: PageDetail; boardKey: string; canEdit: boolean; isAdmin: boolean }) {
  const { mutate, pending, error } = useMutation();
  const [deleted, remove] = useActionState(deletePageAction.bind(null, slug, boardKey), {});
  const [deleting, setDeleting] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-column/40 px-3.5 py-2.5 text-[13px]">
      <p className="mr-auto">This page is archived.</p>
      {canEdit && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => mutate(() => restorePageAction(slug, { pageId: page.id }))}>
          Restore
        </Button>
      )}
      {isAdmin && (
        <Button size="sm" variant="destructive" disabled={pending} onClick={() => setDeleting(true)}>
          Delete
        </Button>
      )}
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {page.title}?</AlertDialogTitle>
            <AlertDialogDescription>This deletes it for everyone, with any archived pages inside it. It cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <form action={remove} className="grid gap-4">
            <input type="hidden" name="pageId" value={page.id} />
            <FormMessage state={deleted} />
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <SubmitButton variant="destructive">Delete page</SubmitButton>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
