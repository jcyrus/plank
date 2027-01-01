"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWorkspaceSidebar } from "@/components/common/workspace-shell";
import { cn } from "@/lib/utils";

/** A board's pages: its tasks, its knowledgebase and the chat, where there is one. */
export function boardPages(base: string, chat: boolean, pathname: string): { href: string; label: string; active: boolean }[] {
  return [
    { href: base, label: "Tasks", active: pathname === base },
    ...[{ href: `${base}/docs`, label: "Knowledgebase" }, ...(chat ? [{ href: `${base}/chat`, label: "Chat" }] : [])].map((page) => ({
      ...page,
      active: pathname === page.href || pathname.startsWith(`${page.href}/`),
    })),
  ];
}

/** Goes between a board's pages, on phones and while the sidebar is hidden. Otherwise the sidebar has the same links. */
export function BoardTabs({ slug, boardKey, chat, className }: { slug: string; boardKey: string; chat: boolean; className?: string }) {
  const pathname = usePathname();
  const { collapsed } = useWorkspaceSidebar();
  return (
    <nav aria-label="Board pages" className={cn("flex shrink-0 items-center gap-0.5", !collapsed && "md:hidden", className)}>
      {boardPages(`/w/${slug}/b/${boardKey}`, chat, pathname).map(({ href, label, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          className="touch-target relative rounded-[8px] px-2.5 py-1 pointer-coarse:py-2 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.045] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 aria-[current=page]:bg-foreground/[0.07] aria-[current=page]:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
