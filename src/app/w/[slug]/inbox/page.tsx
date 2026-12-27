import { InboxIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LocalTime } from "@/components/board/task-bits";
import { cn } from "@/lib/utils";
import { loadWorkspace } from "@/lib/workspace-page";
import { listNotifications, wantsEmail } from "@/services/notifications";
import { EmailChoice } from "./email-choice";
import { MarkAllRead } from "./mark-all-read";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ params }: PageProps<"/w/[slug]/inbox">) {
  const { slug } = await params;
  const { items, emails } = await loadWorkspace(slug, async (ctx) => ({
    items: await listNotifications(ctx),
    emails: await wantsEmail(ctx),
  }));
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-5">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h1>Inbox</h1>
        {items.some(({ read }) => !read) && <MarkAllRead slug={slug} />}
      </div>
      <EmailChoice slug={slug} on={emails} />
      {items.length ? (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
          {items.map((item) => {
            const key = `${item.boardKey}-${item.taskNumber}`;
            return (
              <li key={item.id}>
                <Link
                  href={`/w/${slug}/b/${item.boardKey}?task=${key}`}
                  prefetch={false}
                  className={cn(
                    "flex items-start gap-3 px-4 py-3 -outline-offset-2 transition-colors duration-150 hover:bg-foreground/[0.03] focus-visible:outline-2 focus-visible:outline-ring",
                    !item.read && "bg-primary/[0.03]",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn("mt-2 size-2 shrink-0 rounded-full", item.read ? "bg-transparent" : "bg-primary")}
                  />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className={cn("truncate text-[13.5px]", !item.read && "font-semibold")}>
                      {!item.read && <span className="sr-only">Unread: </span>}
                      {item.taskTitle}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      {item.actor} {item.kind === "assigned" ? "assigned " : "mentioned you in "}
                      <span className="font-mono text-[11px]">{key}</span>
                      {item.kind === "assigned" ? " to you" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
                    <LocalTime date={item.createdAt} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="grid justify-items-center gap-2 rounded-2xl border border-border/80 bg-card px-6 py-12 text-center shadow-(--card-shadow)">
          <span className="grid size-10 place-items-center rounded-xl bg-column text-muted-foreground">
            <InboxIcon aria-hidden className="size-5" />
          </span>
          <p className="font-semibold">All caught up</p>
          <p className="max-w-sm text-[13px] text-muted-foreground">
            Nothing here yet. Tasks assigned to you and mentions of you will appear here.
          </p>
        </div>
      )}
    </div>
  );
}
