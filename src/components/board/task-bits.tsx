"use client";

import { AlertCircleIcon, TriangleAlertIcon } from "lucide-react";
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
const PRIORITY_TONE: Record<Exclude<Priority, "none">, string> = {
  low: "text-muted-foreground",
  medium: "text-priority-medium",
  high: "text-priority-high",
  urgent: "rounded-[5px] bg-destructive/10 px-1 py-0.5 text-destructive",
};

/** Always three bars, so one filled bar reads as "low" and not as a speck. */
function PriorityBars({ level }: { level: number }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className="size-3.5">
      {[0, 1, 2].map((bar) => (
        <rect key={bar} x={2 + bar * 4.5} y={10 - bar * 4} width="3" height={4 + bar * 4} rx="1" opacity={bar < level ? 1 : 0.28} />
      ))}
    </svg>
  );
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  if (priority === "none") return null;
  return (
    <span title={PRIORITY_NAMES[priority]} className={cn("inline-flex items-center justify-center", PRIORITY_TONE[priority])}>
      {priority === "urgent" ? <TriangleAlertIcon aria-hidden className="size-3.5" /> : <PriorityBars level={LEVELS[priority]} />}
      <span className="sr-only">{PRIORITY_NAMES[priority]} priority</span>
    </span>
  );
}

export function LabelChip({ label }: { label: Label }) {
  return (
    <span
      data-accent={label.color}
      className="inline-flex max-w-44 items-center gap-1.5 rounded-full bg-(--flag-bg) px-2 py-0.5 text-[11px] leading-4 font-medium text-(--flag)"
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--flag)" />
      <span className="truncate">{label.name}</span>
    </span>
  );
}

const AVATAR_TONES = [
  "bg-[#e8f0fe] text-[#1a56b0] dark:bg-[#1e3152] dark:text-[#8ebdff]",
  "bg-[#e6f5ec] text-[#18643c] dark:bg-[#1a3827] dark:text-[#7be0a5]",
  "bg-[#fef2e4] text-[#9e4f0e] dark:bg-[#3f2814] dark:text-[#ffb873]",
  "bg-[#f3eafc] text-[#6a329f] dark:bg-[#311f42] dark:text-[#d5a8ff]",
  "bg-[#fdebed] text-[#a32638] dark:bg-[#3e1d23] dark:text-[#ff98a4]",
  "bg-[#eceef2] text-[#424b57] dark:bg-[#2a2e35] dark:text-[#c7cfd9]",
];

function toneFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length] ?? AVATAR_TONES[0]!;
}

export function Avatar({ person, className }: { person: Person; className?: string }) {
  const initials = person.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");
  return (
    <span
      title={person.name}
      className={cn(
        "grid size-5.5 shrink-0 place-items-center rounded-full text-[10px] font-semibold",
        toneFor(person.name),
        className,
      )}
    >
      <span aria-hidden>{initials}</span>
      <span className="sr-only">Assigned to {person.name}</span>
    </span>
  );
}

const SHOWN = 3;

/** Initials for everyone on a task, shortened when there are many. */
export function Assignees({ ids, people, stacked }: { ids: string[]; people: Person[]; stacked?: boolean }) {
  const assigned = people.filter(({ id }) => ids.includes(id));
  const extra = assigned.slice(assigned.length > SHOWN ? SHOWN - 1 : SHOWN);
  return (
    <span className={cn("flex shrink-0", stacked ? "-space-x-0.5 *:ring-2 *:ring-card" : "gap-1")}>
      {assigned.slice(0, assigned.length - extra.length).map((person) => (
        <Avatar key={person.id} person={person} />
      ))}
      {extra.length > 0 && (
        <span
          title={extra.map(({ name }) => name).join(", ")}
          className="grid h-5.5 min-w-5.5 place-items-center rounded-full bg-secondary px-1 text-[10px] font-semibold text-secondary-foreground"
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
    <time
      dateTime={card.dueDate}
      className={cn(
        "text-[11.5px] whitespace-nowrap tabular-nums",
        overdue && "rounded-[5px] bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive",
      )}
    >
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
    <div
      role="alert"
      className="flex items-center gap-2.5 rounded-[11px] border border-destructive/30 bg-destructive/[0.08] px-3.5 py-2.5 text-[13px] text-destructive"
    >
      <AlertCircleIcon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
      <button
        type="button"
        className="shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-medium transition-colors hover:bg-destructive/12"
        onClick={onDismiss}
      >
        Dismiss
      </button>
    </div>
  );
}
