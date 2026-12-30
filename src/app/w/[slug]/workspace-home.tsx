"use client";

import { ChevronRightIcon, InboxIcon, KanbanIcon, LockIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DueDate, LocalTime, PriorityIcon } from "@/components/board/task-bits";
import { SidebarRevealButton } from "@/components/common/workspace-shell";
import { useIsClient } from "@/hooks/use-is-client";
import { localDate } from "@/lib/filters";
import { cn } from "@/lib/utils";
import type { BoardSummary } from "@/services/boards";
import type { HomeTask } from "@/services/home";
import type { Notification } from "@/services/notifications";

const panel = "min-w-0 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)";
const row = "flex min-w-0 items-center gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const more = "w-full py-3 text-[13px] font-medium text-primary-text hover:bg-primary/5 focus-visible:-outline-offset-2";
const empty = "px-5 py-8 text-center text-[13px] text-muted-foreground";
const filters = ["All", "Overdue", "Today", "Upcoming"] as const;
type Filter = typeof filters[number];

interface Props {
  slug: string;
  name: string | null;
  boards: BoardSummary[];
  tasks: HomeTask[];
  unread: Notification[];
}

function useLocalTime() {
  const ready = useIsClient();
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  return ready ? new Date() : null;
}

export function WorkspaceHome({ slug, name, boards, tasks, unread }: Props) {
  const base = `/w/${slug}`;
  const now = useLocalTime();
  const today = now && localDate(now);
  const end = now && localDate(now, 7);
  const [filter, setFilter] = useState<Filter>("All");
  const [limit, setLimit] = useState(8);
  const [expanded, setExpanded] = useState(false);
  const groups: Record<Filter, HomeTask[]> = { All: tasks, Overdue: [], Today: [], Upcoming: [] };
  const counts = new Map<string, number>();
  for (const task of tasks) {
    counts.set(task.boardKey, (counts.get(task.boardKey) ?? 0) + 1);
    if (!today || !end || !task.dueDate) continue;
    if (task.dueDate < today) groups.Overdue.push(task);
    else if (task.dueDate === today) groups.Today.push(task);
    else if (task.dueDate <= end) groups.Upcoming.push(task);
  }
  const ranked = boards.toSorted((a, b) => Number(counts.has(b.key)) - Number(counts.has(a.key)));
  const visible = groups[filter];
  const due = groups.Today.length;
  const late = groups.Overdue.length;
  const first = name?.trim().split(/\s+/)[0];
  const hour = now?.getHours() ?? 0;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const summary = [
    due && `${due} ${due === 1 ? "task" : "tasks"} due today`,
    late && `${late} ${due ? "" : late === 1 ? "task " : "tasks "}overdue`,
  ].filter(Boolean).join(" and ");

  return (
    <div className="mx-auto w-full max-w-[1100px]">
      <div data-inline-sidebar-reveal className="flex min-h-9 items-center gap-2">
        <SidebarRevealButton />
        <span className="text-sm font-semibold">Home</span>
        <span className="ml-auto text-xs text-muted-foreground">
          {now?.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
        </span>
      </div>
      <header className="pt-6 pb-7 md:pt-10 md:pb-8">
        <h1 className="text-[clamp(1.5rem,3vw,2rem)] tracking-tight">
          {now ? greeting : "Welcome"}{first && `, ${first}`}
        </h1>
        <p className="mt-1 min-h-5 text-sm text-muted-foreground" aria-live="polite">
          {now && (summary ? `You have ${summary}.` : tasks.length ? "Nothing overdue or due today." : "No open tasks assigned to you.")}
        </p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <section aria-label="My tasks" className={panel}>
          <div className="grid gap-4 p-4">
            <h2 className="text-[15px]">My tasks</h2>
            <div role="group" aria-label="Filter tasks" className="flex flex-wrap gap-1 rounded-xl bg-column p-1">
              {filters.map((label) => (
                <button key={label} aria-pressed={filter === label}
                  onClick={() => { setFilter(label); setLimit(8); }}
                  className={cn("flex flex-auto items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors",
                    label === filter ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  {label}
                  <span className={cn("tabular-nums", label === "Overdue" && late > 0 ? "text-destructive" : "text-muted-foreground")}>
                    {now || label === "All" ? groups[label].length : null}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="divide-y divide-border/70 border-t">
            {visible.slice(0, limit).map((task) => {
              const key = `${task.boardKey}-${task.number}`;
              return (
                <Link key={task.id} prefetch={false} href={`${base}/b/${task.boardKey}?task=${key}`} className={row}>
                  <span className="grid w-5 shrink-0 place-items-center"><PriorityIcon priority={task.priority} /></span>
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="truncate text-[13.5px] font-medium">{task.title}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      <span className="font-mono text-[11px]">{key}</span> · {task.boardName} · {task.status}
                    </span>
                  </span>
                  {task.dueDate === today && today
                    ? <time dateTime={today} className="text-xs font-medium text-primary-text">Today</time>
                    : <DueDate card={task} />}
                </Link>
              );
            })}
            {!visible.length && <p className={empty}>{filter === "All" ? "Your assignments will appear here." :
              filter === "Today" ? "Nothing due today." : filter === "Upcoming" ? "Nothing due in the next seven days." : "Nothing overdue."}</p>}
            {visible.length > limit && <button className={more} onClick={() => setLimit(limit + 8)}>Show more</button>}
          </div>
        </section>
        <aside className="grid min-w-0 gap-5">
          <section aria-label="Inbox" className={panel}>
            <div className="flex items-center justify-between p-4">
              <h2 className="text-[15px]">Inbox</h2>
              <Link href={`${base}/inbox`} className="text-xs font-medium text-primary-text hover:underline">View all</Link>
            </div>
            <div className="divide-y divide-border/70 border-t">
              {unread.map((item) => (
                <Link key={item.id} prefetch={false} className={row}
                  href={`${base}/b/${item.boardKey}?task=${item.boardKey}-${item.taskNumber}`}>
                  <span aria-hidden className="mt-1.5 size-2 shrink-0 self-start rounded-full bg-primary" />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-[13px] font-medium">{item.actor} {item.kind === "assigned" ? "assigned you a task" : "mentioned you"}</span>
                    <span className="truncate text-[13px]">{item.taskTitle}</span>
                    <span className="text-[11px] text-muted-foreground"><LocalTime date={item.createdAt} /></span>
                  </span>
                </Link>
              ))}
              {!unread.length && <p className="flex items-center gap-2 px-4 py-5 text-[13px] text-muted-foreground">
                <InboxIcon aria-hidden className="size-4" /> All caught up
              </p>}
            </div>
          </section>
          <section aria-label="My boards" className={panel}>
            <h2 className="p-4 text-[15px]">My boards</h2>
            <div className="divide-y divide-border/70 border-t">
              {ranked.slice(0, expanded ? undefined : 5).map((board) => {
                const count = counts.get(board.key) ?? 0;
                return (
                  <Link key={board.key} href={`${base}/b/${board.key}`} prefetch={false} className={row}>
                    {board.visibility === "restricted" ? <LockIcon aria-label="Restricted" className="size-4 shrink-0" /> :
                      <KanbanIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
                    <span className="flex-1 truncate text-[13px] font-medium">{board.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{count} {count === 1 ? "task" : "tasks"}<span className="sr-only"> assigned to you</span></span>
                    <ChevronRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
                  </Link>
                );
              })}
              {boards.length > 5 && <button className={more} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? "Show fewer boards" : `Show all ${boards.length} boards`}
              </button>}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
