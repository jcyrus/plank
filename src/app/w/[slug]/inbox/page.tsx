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
    <div className="grid max-w-2xl gap-6">
      <div className="flex min-h-8 items-center justify-between">
        <h1>Inbox</h1>
        {items.some(({ read }) => !read) && <MarkAllRead slug={slug} />}
      </div>
      <EmailChoice slug={slug} on={emails} />
      {items.length ? (
        <ul className="divide-y border-y">
          {items.map((item) => {
            const key = `${item.boardKey}-${item.taskNumber}`;
            return (
              <li key={item.id}>
                <Link
                  href={`/w/${slug}/b/${item.boardKey}?task=${key}`}
                  prefetch={false}
                  className="flex gap-3 px-2 py-2.5 -outline-offset-2 transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span
                    aria-hidden
                    className={cn("mt-1.5 size-2 shrink-0 rounded-full", item.read ? "bg-transparent" : "bg-primary")}
                  />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className={cn("truncate", !item.read && "font-medium")}>
                      {!item.read && <span className="sr-only">Unread: </span>}
                      {item.taskTitle}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.actor} {item.kind === "assigned" ? `assigned ${key} to you` : `mentioned you in ${key}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    <LocalTime date={item.createdAt} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing here yet. Tasks assigned to you and mentions of you will appear here.</p>
      )}
    </div>
  );
}
