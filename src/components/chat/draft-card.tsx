"use client";

import { CheckIcon, InfoIcon, PencilIcon, PlusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { Avatar, DueDate, LabelChip, PRIORITY_NAMES, PriorityIcon } from "@/components/board/task-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITIES, type Priority } from "@/lib/roles";
import { taskPath } from "@/lib/task-link";
import { useDraftBoard } from "./draft-board";
import type { ShownDraft } from "./use-chat";

interface Props {
  draft: ShownDraft;
  /** While an answer is on its way, or tasks are being added. */
  busy: boolean;
  onChange: (next: Partial<ShownDraft>) => void;
  onAdd: () => void;
  onDiscard: () => void;
  /** The only draft, so adding it is the main thing to do. Otherwise that is adding them all. */
  only: boolean;
}

export function DraftCard({ draft, busy, onChange, onAdd, onDiscard, only }: Props) {
  const { slug, boardKey, columns, labels, people, openTask } = useDraftBoard();
  const [editing, setEditing] = useState(false);
  const column = columns.find(({ id }) => id === draft.columnId);
  const open = editing || Boolean(draft.error);
  const added = draft.added;

  if (added) {
    const look = "shrink-0 rounded-[5px] font-mono text-[12px] text-primary-text underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40";
    return (
      <li className="flex items-center gap-2.5 px-3.5 py-3">
        <CheckIcon aria-hidden className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span className="min-w-0 flex-1 truncate">{draft.title}</span>
        {openTask ? (
          <button type="button" onClick={(event) => openTask(added.number, event)} aria-label={`Open ${added.key}`} className={look}>
            {added.key}
          </button>
        ) : (
          <Link href={taskPath(slug, boardKey, added.number)} aria-label={`Open ${added.key}`} className={look}>
            {added.key}
          </Link>
        )}
      </li>
    );
  }
  return (
    <li className="px-3.5 py-3.5">
      <article aria-label={`Draft: ${draft.title}`}>
        <fieldset disabled={busy} className="grid gap-2.5">
          {draft.error && (
            <p role="alert" className="rounded-[9px] bg-destructive/[0.08] px-2.5 py-2 text-[12.5px] text-destructive">
              {draft.error}
            </p>
          )}
          {open ? (
            <DraftFields
              draft={draft}
              onChange={(next) => {
                // Stays open once the message about what went wrong is gone.
                setEditing(true);
                onChange({ ...next, error: undefined });
              }}
            />
          ) : (
            <>
              <p className="font-semibold wrap-anywhere">{draft.title}</p>
              {draft.description && (
                // All of it can be read before it is added. Focusable, so that the keyboard can scroll it.
                <div
                  role="group"
                  aria-label="Description"
                  tabIndex={0}
                  className="plank-scroll max-h-44 overflow-y-auto rounded-[5px] text-[13px] wrap-anywhere whitespace-pre-wrap text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
                >
                  {draft.description}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 font-medium">{column?.name ?? "No column"}</span>
                <PriorityIcon priority={draft.priority} />
                {labels
                  .filter(({ id }) => draft.labelIds.includes(id))
                  .map((label) => (
                    <LabelChip key={label.id} label={label} />
                  ))}
                <DueDate card={draft} />
                {people
                  .filter(({ id }) => draft.assigneeIds.includes(id))
                  .map((person) => (
                    <Avatar key={person.id} person={person} />
                  ))}
              </div>
            </>
          )}
          {draft.similar && (
            <Hint warning>
              <strong className="font-mono font-semibold">{draft.similar.key}</strong>
              {draft.similar.archived ? " (archived)" : ""} looks similar: “{draft.similar.title}”. You may not need this one.
            </Hint>
          )}
          {draft.notes.map((note) => (
            <Hint key={note}>{note}</Hint>
          ))}
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant={only ? "default" : "outline"} disabled={draft.adding || !draft.title.trim() || !column} aria-label={`Add ${draft.title}`} onClick={onAdd}>
              <PlusIcon /> {draft.adding ? "Adding" : "Add"}
            </Button>
            {!draft.error && (
              <Button size="sm" variant="ghost" aria-label={`${open ? "Finish editing" : "Edit"} ${draft.title}`} onClick={() => setEditing(!editing)}>
                {open ? <CheckIcon /> : <PencilIcon />} {open ? "Done" : "Edit"}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" aria-label={`Discard ${draft.title}`} onClick={onDiscard}>
              Discard
            </Button>
          </div>
        </fieldset>
      </article>
    </li>
  );
}

function Hint({ warning, children }: { warning?: boolean; children: ReactNode }) {
  const Icon = warning ? TriangleAlertIcon : InfoIcon;
  return (
    <p className="flex gap-2 rounded-[9px] bg-foreground/[0.04] px-2.5 py-2 text-[12.5px] text-muted-foreground">
      <Icon aria-hidden className={`mt-0.5 size-3.5 shrink-0 ${warning ? "text-priority-high" : ""}`} />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

function DraftFields({ draft, onChange }: Pick<Props, "draft" | "onChange">) {
  const { columns, labels, people } = useDraftBoard();
  const id = useId();
  const known = columns.some((column) => column.id === draft.columnId);
  return (
    <div className="grid gap-2.5">
      <Field id={`${id}-title`} label="Title">
        <Input id={`${id}-title`} value={draft.title} maxLength={500} onChange={(event) => onChange({ title: event.target.value })} />
      </Field>
      <Field id={`${id}-description`} label="Description">
        <Textarea
          id={`${id}-description`}
          rows={5}
          value={draft.description}
          maxLength={20_000}
          onChange={(event) => onChange({ description: event.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2.5">
        <Field id={`${id}-column`} label="Column">
          <NativeSelect
            id={`${id}-column`}
            className="w-full"
            aria-invalid={!known || undefined}
            value={known ? draft.columnId : ""}
            onChange={(event) => onChange({ columnId: event.target.value })}
          >
            {!known && <NativeSelectOption value="">Choose a column</NativeSelectOption>}
            {columns.map((column) => (
              <NativeSelectOption key={column.id} value={column.id}>
                {column.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field id={`${id}-priority`} label="Priority">
          <NativeSelect
            id={`${id}-priority`}
            className="w-full"
            value={draft.priority}
            onChange={(event) => onChange({ priority: event.target.value as Priority })}
          >
            {PRIORITIES.map((priority) => (
              <NativeSelectOption key={priority} value={priority}>
                {PRIORITY_NAMES[priority]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Several id={`${id}-people`} label="Assignees" items={people} chosen={draft.assigneeIds} onChange={(assigneeIds) => onChange({ assigneeIds })} />
        <Several id={`${id}-labels`} label="Labels" items={labels} chosen={draft.labelIds} onChange={(labelIds) => onChange({ labelIds })} />
        <Field id={`${id}-due`} label="Due date">
          <Input id={`${id}-due`} type="date" value={draft.dueDate ?? ""} onChange={(event) => onChange({ dueDate: event.target.value || null })} />
        </Field>
      </div>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <Label htmlFor={id} className="text-[12px]">
        {label}
      </Label>
      {children}
    </div>
  );
}

interface SeveralProps {
  id: string;
  label: string;
  items: { id: string; name: string }[];
  chosen: string[];
  onChange: (next: string[]) => void;
}

/** Any number of people or labels: each one chosen can be removed, and the list adds another. */
function Several({ id, label, items, chosen, onChange }: SeveralProps) {
  return (
    <Field id={id} label={label}>
      <NativeSelect id={id} className="w-full" value="" onChange={(event) => onChange([...chosen, event.target.value])}>
        <NativeSelectOption value="">{chosen.length ? "Add another" : "None"}</NativeSelectOption>
        {items
          .filter((item) => !chosen.includes(item.id))
          .map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {item.name}
            </NativeSelectOption>
          ))}
      </NativeSelect>
      <div className="flex flex-wrap gap-1 empty:hidden">
        {items
          .filter((item) => chosen.includes(item.id))
          .map((item) => (
            <span key={item.id} className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-foreground/[0.06] py-0.5 pr-0.5 pl-2 text-[11.5px]">
              <span className="truncate">{item.name}</span>
              <button
                type="button"
                aria-label={`Remove ${item.name}`}
                onClick={() => onChange(chosen.filter((other) => other !== item.id))}
                className="grid size-5 shrink-0 place-items-center rounded-full outline-none hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/40"
              >
                <XIcon aria-hidden className="size-3" />
              </button>
            </span>
          ))}
      </div>
    </Field>
  );
}
