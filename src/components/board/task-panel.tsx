"use client";

import { ChevronDownIcon, LinkIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";
import { lazy, type ReactNode, Suspense, useEffect, useOptimistic, useRef, useState } from "react";
import {
  addCommentAction,
  deleteCommentAction,
  deleteTaskAction,
  editCommentAction,
  editDescriptionAction,
} from "@/app/w/[slug]/b/actions";
import { onLeave } from "@/lib/leave";
import { markReadAction } from "@/app/w/[slug]/inbox/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SheetTitle } from "@/components/ui/sheet";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useMutation } from "@/hooks/use-mutation";
import { PRIORITIES, type Priority } from "@/lib/roles";
import type { Attachment } from "@/services/attachments";
import type { Person } from "@/services/boards";
import type { Comment, TaskDetail } from "@/services/tasks";
import { useDescriptionImages } from "./use-description-images";
import { MediaViewer } from "./media-viewer";
import { TaskAgentPrompt, type PanelPrompt } from "./task-agent-prompt";
import { Attachments } from "./attachments";
import { useBoard } from "./board-context";
import { MentionTextarea } from "./mention-textarea";
import { type DescriptionHandle, PlainDescription } from "./plain-description";
import { changedFields, type TaskChange } from "@/lib/task-change";
import { sendChange } from "./send-change";
import { DueDate, ErrorBanner, LabelChip, LocalTime, PRIORITY_NAMES } from "./task-bits";

const loadEditor = () => import("./description-editor");
/** Downloaded on first use, as it is large. Should that fail, people can still write Markdown. */
const DescriptionEditor = lazy(() => loadEditor().catch(() => ({ default: PlainDescription })));

const PENDING = "pending";

export type RenderedComment = Comment & { rendered: ReactNode };

/** What a card already shows, which is enough to open the panel at once. */
export type TaskFields = Omit<TaskDetail, "comments" | "description" | "descriptionVersion">;

/** Everything the server adds. */
export interface LoadedTask {
  prompt: PanelPrompt | null;
  task: Omit<TaskDetail, "comments">;
  /** The description. Markdown is rendered on the server and handed over ready to show. */
  rendered: ReactNode;
  comments: RenderedComment[];
  files: Attachment[];
  uploadLimit: number | null;
  /** Someone notified this person about the task, and they have not seen it yet. */
  hasUnread: boolean;
}

export function TaskPanel({ task, loaded }: { task: TaskFields; loaded: LoadedTask | null }) {
  const { slug, boardKey, columns, labels, people, userId, canEdit, isAdmin, closeTask, remember, heading, full, setFull, copyLink } = useBoard();
  const hasUnread = loaded?.hasUnread ?? false;
  const others = people.filter(({ id }) => id !== userId);
  const { mutate, pending, error, dismiss } = useMutation();
  const [shown, patch] = useOptimistic(task, (current, change: Partial<typeof task>) => ({ ...current, ...change }));
  // Editors register unsaved text here, so closing the panel can ask first.
  const drafts = useRef(new Set<string>());
  const setDraft = (name: string, dirty: boolean) => {
    if (dirty) drafts.current.add(name);
    else drafts.current.delete(name);
  };
  const taskId = task.id;
  useEffect(() => {
    // Best effort: if it fails, the notification simply stays unread.
    if (hasUnread) void markReadAction(slug, { taskId }).catch(() => undefined);
  }, [hasUnread, slug, taskId]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (drafts.current.size) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function mayDiscard() {
    if (!drafts.current.size) return true;
    const uploading = drafts.current.has("upload") && drafts.current.size === 1;
    return window.confirm(uploading ? "A file is still uploading. Leave this task anyway?" : "Discard your unsaved changes?");
  }
  useEffect(() => onLeave(mayDiscard), []);

  function edit(change: TaskChange, onSuccess?: () => void) {
    mutate(() => sendChange(slug, taskId, change), {
      optimistic: () => patch(changedFields(shown, change)),
      onSuccess,
      onError: remember(shown, change),
    });
  }

  const attached = labels.filter(({ id }) => shown.labelIds.includes(id));
  return (
    <div data-saving={pending || undefined} className="flex min-h-full flex-col">
      <div className="glass-chrome sticky top-0 z-10 flex items-center gap-2 border-b px-5 py-3 pr-14 sm:rounded-t-2xl">
        <span className="inline-flex items-center rounded-[6px] bg-foreground/[0.06] px-2 py-0.5 font-mono text-[11.5px] font-medium text-muted-foreground tabular-nums">
          {boardKey}-{task.number}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="Copy link (L)"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => copyLink(shown)}
          >
            <LinkIcon /> Copy link
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={full ? "Shrink to side panel" : "Open full view"}
            title={full ? "Shrink to side panel (F)" : "Open full view (F)"}
            // The address is still catching up, and would undo it.
            disabled={Boolean(heading)}
            // Below this the panel already fills the screen.
            className="text-muted-foreground hover:text-foreground max-sm:hidden"
            onClick={() => setFull(!full)}
          >
            {full ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
        </span>
      </div>
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 p-5 lg:group-data-full/task:mx-auto lg:group-data-full/task:w-full lg:group-data-full/task:max-w-[72rem] lg:group-data-full/task:grid-cols-[minmax(0,1fr)_22rem] lg:group-data-full/task:grid-rows-[auto_1fr] lg:group-data-full/task:gap-x-8 lg:group-data-full/task:p-8">
      <div className="grid content-start gap-5">
      <div className="grid gap-1">
        <SheetTitle className="sr-only">{shown.title}</SheetTitle>
        {canEdit ? (
          <TitleEditor
            title={shown.title}
            onSave={(title, onSaved) => edit({ title }, onSaved)}
            onDraft={(dirty) => setDraft("title", dirty)}
          />
        ) : (
          <p className="text-[19px] leading-snug font-semibold tracking-[-0.02em] wrap-anywhere">{shown.title}</p>
        )}
      </div>
      <ErrorBanner message={error} onDismiss={dismiss} />
      {task.archived && (
        <div className="flex items-center justify-between gap-3 rounded-[11px] border bg-column/80 px-3.5 py-2.5">
          <p className="text-[13px] font-medium">This task is archived.</p>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => edit({ archived: false, aboveId: null, belowId: null })}>
              Restore
            </Button>
          )}
        </div>
      )}
      </div>

      <dl className="lg:group-data-full/task:sticky lg:group-data-full/task:top-20 lg:group-data-full/task:col-start-2 lg:group-data-full/task:row-span-2 lg:group-data-full/task:row-start-1 lg:group-data-full/task:self-start lg:group-data-full/task:grid-cols-[5.5rem_minmax(0,1fr)] grid grid-cols-[6.5rem_1fr] items-center gap-x-2 gap-y-2.5 rounded-xl border border-border/75 bg-column/60 p-3.5 [&_dt]:text-[12.5px] [&_dt]:font-medium [&_dt]:text-muted-foreground">
        <dt id="field-column">Column</dt>
        <dd>
          {canEdit && !task.archived ? (
            <NativeSelect
              size="sm"
              aria-labelledby="field-column"
              value={shown.columnId}
              onChange={(event) => edit({ columnId: event.target.value, aboveId: null, belowId: null })}
            >
              {columns.map(({ id, name }) => (
                <NativeSelectOption key={id} value={id}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : (
            columns.find(({ id }) => id === shown.columnId)?.name
          )}
        </dd>
        <dt id="field-assignees">Assignees</dt>
        <dd className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
          {people
            .filter(({ id }) => shown.assigneeIds.includes(id))
            .map(({ id, name }) => (
              <span key={id} className="max-w-48 truncate">
                {name}
              </span>
            ))}
          {canEdit ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
                {shown.assigneeIds.length ? "Edit assignees" : "Assign"} <ChevronDownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-72 w-60">
                {people.map(({ id, name }) => {
                  const checked = shown.assigneeIds.includes(id);
                  return (
                    <DropdownMenuCheckboxItem
                      key={id}
                      closeOnClick={false}
                      checked={checked}
                      onCheckedChange={(assigned) => edit({ userId: id, assigned })}
                    >
                      <span className="truncate">{name}</span>
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            shown.assigneeIds.length === 0 && <span className="text-muted-foreground">None</span>
          )}
        </dd>
        <dt id="field-priority">Priority</dt>
        <dd>
          {canEdit ? (
            <NativeSelect
              size="sm"
              aria-labelledby="field-priority"
              value={shown.priority}
              onChange={(event) => edit({ priority: event.target.value as Priority })}
            >
              {PRIORITIES.map((priority) => (
                <NativeSelectOption key={priority} value={priority}>
                  {PRIORITY_NAMES[priority]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : (
            PRIORITY_NAMES[shown.priority]
          )}
        </dd>
        <dt id="field-due">Due date</dt>
        <dd>
          {canEdit ? (
            <DueDateEditor value={shown.dueDate} onSave={(dueDate) => edit({ dueDate })} />
          ) : (
            (shown.dueDate && <DueDate card={shown} doneColumnId={columns.at(-1)?.id} />) || "None"
          )}
        </dd>
        <dt id="field-labels">Labels</dt>
        <dd className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
          {attached.map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
          {canEdit && labels.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
                {attached.length ? "Edit labels" : "Add labels"} <ChevronDownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-72 w-52">
                {labels.map((label) => {
                  const checked = shown.labelIds.includes(label.id);
                  return (
                    <DropdownMenuCheckboxItem
                      key={label.id}
                      closeOnClick={false}
                      checked={checked}
                      onCheckedChange={(on) => edit({ labelId: label.id, on })}
                    >
                      <LabelChip label={label} />
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            attached.length === 0 && (
              <span className="text-muted-foreground">
                No labels in this workspace
              </span>
            )
          )}
        </dd>
      </dl>

      <div className="grid content-start gap-5">
      {loaded ? (
        <MediaViewer slug={slug} files={loaded.files}>
          <Description
            files={loaded.files}
            limit={loaded.uploadLimit}
            slug={slug}
            task={loaded.task}
            rendered={loaded.rendered}
            canEdit={canEdit}
            people={others}
            onDraft={(dirty) => setDraft("description", dirty)}
          />

          {loaded.prompt && <TaskAgentPrompt
            key={taskId}
            prompt={loaded.prompt}
            taskId={taskId}
            editable={canEdit && !loaded.task.archived}
            hasDraft={() => drafts.current.has("description") || drafts.current.has("title")}
            onDraft={dirty => setDraft("prompt", dirty)}
          />}

          <Attachments
            slug={slug}
            taskId={taskId}
            files={loaded.files}
            userId={userId}
            canEdit={canEdit}
            isAdmin={isAdmin}
            limit={loaded.uploadLimit}
            onBusy={(busy) => setDraft("upload", busy)}
          />
          <Comments taskId={taskId} comments={loaded.comments} onDraft={setDraft} />
        </MediaViewer>
      ) : (
        <DetailLoading />
      )}

      {canEdit && (
        <div className="flex items-center gap-2 border-t pt-4">
          {!task.archived && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => edit({ archived: true }, closeTask)}
            >
              Archive task
            </Button>
          )}
          {isAdmin && (
            <AlertDialog>
              <AlertDialogTrigger render={<Button variant="destructive" size="sm" />}>Delete task</AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Delete {boardKey}-{task.number}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    The task and its comments are deleted for good. Archive it instead to keep them.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <Button
                    variant="destructive"
                    onClick={() => mutate(() => deleteTaskAction(slug, { taskId }), { onSuccess: closeTask })}
                  >
                    Delete task
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      )}
      </div>
      </div>
    </div>
  );
}

/** Stands in for the parts a card does not carry. */
function DetailLoading() {
  return (
    <Loading label="Loading task" className="grid gap-7">
      <div className="grid gap-3">
        <h2>Description</h2>
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
      <div className="grid gap-3 border-t pt-4">
        <h2>Comments</h2>
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-3.5 w-3/4" />
      </div>
    </Loading>
  );
}

function Comments({
  taskId,
  comments,
  onDraft,
}: {
  taskId: string;
  comments: RenderedComment[];
  onDraft: (name: string, dirty: boolean) => void;
}) {
  const { slug, people, userId, canEdit, isAdmin } = useBoard();
  const others = people.filter(({ id }) => id !== userId);
  const [shown, add] = useOptimistic(comments, (current, body: string): RenderedComment[] => [
    ...current,
    {
      id: PENDING,
      authorId: userId,
      author: people.find(({ id }) => id === userId)?.name ?? "",
      body,
      createdAt: new Date(),
      edited: false,
      // The server renders Markdown, so until it answers the text shows as typed.
      rendered: <p className="whitespace-pre-wrap wrap-anywhere">{body}</p>,
    },
  ]);
  return (
    <section className="grid gap-4 border-t pt-5" aria-label="Comments">
      <h2>Comments</h2>
      {shown.length > 0 && (
        <ul className="grid gap-3">
          {shown.map((comment) => (
            <CommentItem
              key={comment.id}
              pending={comment.id === PENDING}
              slug={slug}
              comment={comment}
              people={others}
              canEdit={canEdit && comment.authorId === userId}
              canDelete={isAdmin || (canEdit && comment.authorId === userId)}
              onDraft={(dirty) => onDraft(comment.id, dirty)}
            />
          ))}
        </ul>
      )}
      {canEdit ? (
        <CommentEditor
          label="Add a comment"
          submit="Comment"
          people={others}
          optimistic={add}
          action={(body, mentions) => addCommentAction(slug, { taskId, body, mentions })}
          onDraft={(dirty) => onDraft("comment", dirty)}
        />
      ) : (
        shown.length === 0 && <p className="text-muted-foreground">No comments yet.</p>
      )}
    </section>
  );
}

function TitleEditor({
  title,
  onSave,
  onDraft,
}: {
  title: string;
  onSave: (title: string, onSaved: () => void) => void;
  onDraft: (dirty: boolean) => void;
}) {
  // Null while untouched. Typed text stays until it is saved, even if the save fails or the page refreshes.
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    setDraft(null);
    onDraft(false);
  };
  const save = () => {
    if (draft === null) return;
    const next = draft.replace(/\s+/g, " ").trim();
    if (!next || next === title) finish();
    else onSave(next, finish);
  };
  return (
    <Textarea
      aria-label="Title"
      rows={1}
      maxLength={500}
      value={draft ?? title}
      onChange={(event) => {
        setDraft(event.target.value);
        onDraft(event.target.value !== title);
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.currentTarget.blur();
      }}
      className="-ml-2 min-h-0 resize-none rounded-[9px] border-transparent bg-transparent px-2 py-1 text-[19px] leading-snug font-semibold tracking-[-0.02em] shadow-none hover:border-border hover:bg-column/50 focus-visible:border-ring focus-visible:bg-card md:text-[19px] dark:bg-transparent dark:hover:bg-white/[0.04] dark:focus-visible:bg-white/[0.06]"
    />
  );
}

function DueDateEditor({ value, onSave }: { value: string | null; onSave: (value: string | null) => void }) {
  // Holds a half-typed date only. Once saved or refused, the stored date shows.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-1">
      <Input
        type="date"
        aria-labelledby="field-due"
        className="h-7 w-40"
        min="2000-01-01"
        max="2999-12-31"
        value={draft ?? value ?? ""}
        onChange={(event) => {
          const next = event.target.value;
          // Typing a year passes through values such as 0002; wait for a plausible one.
          const complete = next !== "" && event.target.validity.valid;
          setDraft(complete ? null : next);
          if (complete) onSave(next);
        }}
        onBlur={() => {
          setDraft(null);
          if (draft === "" && value) onSave(null);
        }}
      />
      {value && (
        <Button variant="ghost" size="sm" aria-label="Clear due date" onClick={() => onSave(null)}>
          Clear
        </Button>
      )}
    </span>
  );
}

function Description({
  files,
  limit,
  slug,
  task,
  rendered,
  canEdit,
  people,
  onDraft,
}: {
  files: Attachment[];
  limit: number | null;
  slug: string;
  task: Omit<TaskDetail, "comments">;
  rendered: ReactNode;
  canEdit: boolean;
  people: Person[];
  onDraft: (dirty: boolean) => void;
}) {
  // The version and text editing began from. A background refresh must not move them, or a stale save would pass.
  const [editing, setEditing] = useState<{ version: number; text: string } | null>(null);
  const editor = useRef<DescriptionHandle>(null);
  const [conflict, setConflict] = useState(false);
  const mentions = useRef(new Set<string>());
  const { mutate, pending, error } = useMutation();

  const images = useDescriptionImages(slug, task.id, files, limit);

  function stop(saved: string[] = []) {
    images.clear(saved);
    setEditing(null);
    setConflict(false);
    onDraft(false);
  }
  function save() {
    if (!editing || !editor.current || pending) return;
    const prepared = images.prepare(editor.current.read());
    if (!prepared) return;
    // After a conflict, saving again means replacing the text now shown above.
    const version = conflict ? task.descriptionVersion : editing.version;
    mutate(() => editDescriptionAction(slug, { taskId: task.id, ...prepared, version, mentions: [...mentions.current] }), {
      onSuccess: (state) => (state.conflict ? setConflict(true) : stop(prepared.images)),
    });
  }

  if (!editing) {
    return (
      <section className="grid gap-2" aria-label="Description">
        <div className="flex items-center justify-between">
          <h2>Description</h2>
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Edit description"
              // A head start, so the editor is usually there by the time of the click.
              onPointerEnter={() => void loadEditor().catch(() => undefined)}
              onClick={() => {
                mentions.current.clear();
                setEditing({ version: task.descriptionVersion, text: task.description });
              }}
            >
              {task.description ? "Edit" : "Add"}
            </Button>
          )}
        </div>
        {task.description ? (
          <div className="rounded-xl border border-border/60 bg-column/25 p-3.5">{rendered}</div>
        ) : (
          <p className="rounded-xl border border-dashed border-border/90 px-3.5 py-4 text-[13px] text-muted-foreground">
            No description.
          </p>
        )}
      </section>
    );
  }
  return (
    <section className="grid gap-2" aria-label="Description">
      <h2>Description</h2>
      {conflict && (
        <div role="alert" className="grid gap-2 rounded-md border border-destructive/40 p-3">
          <p className="text-destructive">
            Someone else changed this description while you were editing, so yours is not saved. This is theirs:
          </p>
          <div className="max-h-60 overflow-y-auto rounded-md bg-muted p-3">
            {task.description ? rendered : "They cleared it."}
          </div>
          <p>Copy anything you need into your text below, then save it over theirs, or cancel to keep theirs.</p>
        </div>
      )}
      <div inert={pending}>
        <Suspense
          fallback={
            <Loading label="Loading editor" className="grid min-h-48 content-start gap-3 rounded-lg border border-input p-3">
              <Skeleton className="h-3.5 w-11/12" />
              <Skeleton className="h-3.5 w-2/3" />
            </Loading>
          }
        >
          <DescriptionEditor
            pasteImages={images.paste}
            imageSource={images.source}
            initial={editing.text}
            people={people}
            onMention={(id) => mentions.current.add(id)}
            onDirty={onDraft}
            onSave={save}
            handle={editor}
          />
        </Suspense>
      </div>
      {images.error && <p role="alert">{images.error}</p>}
      {images.status.map((draft) => draft.uploaded ? null : (
        <div key={draft.id} role="status">
          {draft.name} {draft.error ? <>{draft.error} <Button size="xs" onClick={() => void images.retry(draft)}>Retry</Button></> : `Uploading ${draft.progress}%`}
        </div>
      ))}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={pending || images.status.some(draft => !draft.uploaded && !draft.error)} onClick={save}>
          {conflict ? "Replace theirs with mine" : "Save description"}
        </Button>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => stop()}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function CommentEditor({
  label,
  submit,
  initial = "",
  people,
  action,
  optimistic,
  onDraft,
  onDone,
}: {
  label: string;
  submit: string;
  initial?: string;
  people: Person[];
  action: (body: string, mentions: string[]) => ReturnType<typeof addCommentAction>;
  /** Shows the comment at once and empties the field. The text comes back if saving fails. */
  optimistic?: (body: string) => void;
  onDraft: (dirty: boolean) => void;
  onDone?: () => void;
}) {
  const [body, setBody] = useState(initial);
  const mentions = useRef(new Set<string>());
  const { mutate, pending, error } = useMutation();
  // Typing can go on while a comment is saving, so what happens afterwards depends on the text by then.
  const latest = useRef(initial);
  const write = (value: string) => {
    latest.current = value;
    setBody(value);
    onDraft(value.trim() !== initial.trim());
  };

  function save() {
    if (!body.trim() || pending) return;
    const mentioned = [...mentions.current];
    if (optimistic) {
      write("");
      mentions.current.clear();
      // Not saved yet, so closing the task still asks first.
      onDraft(true);
    }
    mutate(() => action(body, mentioned), {
      optimistic: () => optimistic?.(body),
      onError() {
        if (!optimistic || latest.current) return;
        write(body);
        mentions.current = new Set(mentioned);
      },
      onSuccess() {
        onDraft(Boolean(optimistic && latest.current.trim()));
        onDone?.();
      },
    });
  }
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          save();
        }
      }}
    >
      <MentionTextarea
        aria-label={label}
        placeholder={label}
        rows={3}
        autoFocus={Boolean(onDone)}
        people={people}
        onMention={(id) => mentions.current.add(id)}
        value={body}
        onValueChange={write}
      />
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || !body.trim()}>
          {submit}
        </Button>
        {onDone && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onDraft(false);
              onDone();
            }}
          >
            Cancel
          </Button>
        )}
        <span className="ml-auto text-[11px] text-muted-foreground max-md:hidden">
          <kbd className="rounded-[4px] border bg-column px-1 py-0.5 leading-none">⌘↵</kbd> to send
        </span>
      </div>
    </form>
  );
}

function CommentItem({
  slug,
  comment,
  pending: saving,
  people,
  canEdit,
  canDelete,
  onDraft,
}: {
  slug: string;
  /** Not saved yet, so it cannot be changed. */
  pending: boolean;
  comment: RenderedComment;
  people: Person[];
  canEdit: boolean;
  canDelete: boolean;
  onDraft: (dirty: boolean) => void;
}) {
  const [mode, setMode] = useState<"read" | "edit" | "delete">("read");
  const { mutate, pending, error } = useMutation();
  const initials = (comment.author || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");
  return (
    <li className="grid gap-2 rounded-xl border border-border/75 bg-column/35 p-3.5">
      <div className="flex min-h-6 items-center gap-2 text-xs text-muted-foreground">
        <span
          aria-hidden
          className="grid size-5.5 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground"
        >
          {initials}
        </span>
        <span className="font-semibold text-foreground">{comment.author}</span>
        {saving ? <span>Saving</span> : <LocalTime date={comment.createdAt} />}
        {comment.authorId === null && <span>Imported</span>}
        {comment.edited && <span>Edited</span>}
        {mode === "read" && !saving && (
          <span className="ml-auto flex">
            {canEdit && (
              <Button variant="ghost" size="xs" aria-label="Edit comment" onClick={() => setMode("edit")}>
                Edit
              </Button>
            )}
            {canDelete && (
              <Button variant="ghost" size="xs" aria-label="Delete comment" onClick={() => setMode("delete")}>
                Delete
              </Button>
            )}
          </span>
        )}
      </div>
      {mode === "edit" ? (
        <CommentEditor
          label="Edit comment"
          submit="Save comment"
          initial={comment.body}
          people={people}
          action={(body, mentions) => editCommentAction(slug, { commentId: comment.id, body, mentions })}
          onDraft={onDraft}
          onDone={() => setMode("read")}
        />
      ) : (
        comment.rendered
      )}
      {mode === "delete" && (
        <div className="flex items-center gap-2">
          <span>Delete this comment for good?</span>
          <Button
            variant="destructive"
            size="xs"
            disabled={pending}
            onClick={() => mutate(() => deleteCommentAction(slug, { commentId: comment.id }))}
          >
            Delete
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setMode("read")}>
            Keep
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
