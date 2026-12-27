"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useIsClient } from "@/hooks/use-is-client";
import { isOverdue } from "@/lib/filters";
import type { Priority } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { Label, Person, TaskCard } from "@/services/boards";

export const PRIORITY_NAMES: Record<Priority, string> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};
const LEVELS = { low: 1, medium: 2, high: 3 };

/** Always three bars, so one filled bar reads as "low" and not as a speck. */
function PriorityBars({ level }: { level: number }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className="size-4">
      {[0, 1, 2].map((bar) => (
        <rect key={bar} x={2 + bar * 4.5} y={10 - bar * 4} width="3" height={4 + bar * 4} rx="1" opacity={bar < level ? 1 : 0.3} />
      ))}
    </svg>
  );
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  if (priority === "none") return null;
  return (
    <span title={PRIORITY_NAMES[priority]} className={cn("inline-flex", priority === "urgent" && "text-destructive")}>
      {priority === "urgent" ? <TriangleAlertIcon aria-hidden className="size-4" /> : <PriorityBars level={LEVELS[priority]} />}
      <span className="sr-only">{PRIORITY_NAMES[priority]} priority</span>
    </span>
  );
}

export function LabelChip({ label }: { label: Label }) {
  return (
    <span data-accent={label.color} className="inline-flex max-w-40 items-center gap-1 text-xs text-muted-foreground">
      <span aria-hidden className="size-2 shrink-0 rounded-[1px] bg-(--flag)" />
      <span className="truncate">{label.name}</span>
    </span>
  );
}

export function Avatar({ person }: { person: Person }) {
  const initials = person.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");
  return (
    <span
      title={person.name}
      className="grid size-5 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground"
    >
      <span aria-hidden>{initials}</span>
      <span className="sr-only">Assigned to {person.name}</span>
    </span>
  );
}

const SHOWN = 3;

/** Initials for everyone on a task, shortened when there are many. */
export function Assignees({ ids, people }: { ids: string[]; people: Person[] }) {
  const assigned = people.filter(({ id }) => ids.includes(id));
  const extra = assigned.slice(assigned.length > SHOWN ? SHOWN - 1 : SHOWN);
  return (
    <span className="flex shrink-0 gap-0.5">
      {assigned.slice(0, assigned.length - extra.length).map((person) => (
        <Avatar key={person.id} person={person} />
      ))}
      {extra.length > 0 && (
        <span
          title={extra.map(({ name }) => name).join(", ")}
          className="grid h-5 min-w-5 place-items-center rounded-full bg-secondary px-1 text-[10px] font-semibold text-secondary-foreground"
        >
          <span aria-hidden>+{extra.length}</span>
          <span className="sr-only">Assigned to {extra.map(({ name }) => name).join(", ")}</span>
        </span>
      )}
    </span>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function DueDate({ card, doneColumnId }: { card: Pick<TaskCard, "dueDate" | "columnId">; doneColumnId?: string }) {
  // "Today" depends on the viewer's time zone, so it is judged only in the browser.
  const isClient = useIsClient();
  if (!card.dueDate) return null;
  const [year, month, day] = card.dueDate.split("-").map(Number);
  const now = new Date();
  const overdue = isClient && isOverdue(card, doneColumnId, now);
  const otherYear = isClient && year !== now.getFullYear();
  return (
    <time dateTime={card.dueDate} className={cn("text-xs whitespace-nowrap", overdue && "font-medium text-destructive")}>
      <span className="sr-only">{overdue ? "Overdue since " : "Due "}</span>
      {day} {MONTHS[(month ?? 1) - 1]}
      {otherYear && ` ${year}`}
    </time>
  );
}

export function LocalTime({ date }: { date: Date }) {
  const isClient = useIsClient();
  return (
    <time dateTime={date.toISOString()}>
      {isClient
        ? date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
        : date.toISOString().slice(0, 10)}
    </time>
  );
}

export function ErrorBanner({ message, onDismiss }: { message?: string; onDismiss: () => void }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive"
    >
      {message}
      <button type="button" className="shrink-0 underline underline-offset-2" onClick={onDismiss}>
        Dismiss
      </button>
    </p>
  );
}
